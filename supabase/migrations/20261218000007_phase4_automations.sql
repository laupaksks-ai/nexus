-- =============================================================================
-- NEXUS REPAIR — Fase 4: automatizaciones, WhatsApp, portal del cliente y
-- notificaciones internas.
--
-- Diseño:
--   * Eventos: un trigger sobre repair_status_history encola mensajes según las
--     reglas activas del negocio; las reglas programadas (recordatorio de retiro,
--     garantía por vencer) las encola enqueue_scheduled_automations(), que
--     llama el worker. Cada trabajo tiene una clave de idempotencia única.
--   * Cola: automation_jobs con reintentos y espera creciente. El worker (ruta
--     /api/cron/automations, clave de servicio) toma trabajos con
--     FOR UPDATE SKIP LOCKED, envía y registra el resultado.
--   * Solo se encola si el negocio tiene WhatsApp *conectado* (verificado por
--     el servidor contra la API de Meta). Nunca se simula un envío.
--   * El token de acceso de WhatsApp se guarda cifrado por el servidor
--     (AES-256-GCM, clave fuera de la base) y ningún usuario puede leerlo.
--   * Portal: token aleatorio entregado una sola vez; se guarda su hash,
--     vence y se puede revocar. La función pública no expone IMEI, notas ni
--     diagnóstico interno.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------

/** Número para WhatsApp (549 + área + número). Espejo de toWhatsAppNumber() en src/lib/phone.ts. */
create or replace function public.whatsapp_number(p_phone text)
returns text language sql immutable set search_path = '' as $$
  select case when length(n) = 10 then '549' || n end
  from (select public.normalize_phone(p_phone) n) x;
$$;

/** Variables admitidas en las plantillas. Espejo de TEMPLATE_VARIABLES en src/modules/automations/template.ts. */
create or replace function public.template_variables()
returns text[] language sql immutable set search_path = '' as $$
  select array['cliente', 'negocio', 'telefono_negocio', 'direccion_negocio', 'orden', 'equipo', 'estado',
               'presupuesto', 'total', 'saldo', 'fecha_estimada', 'garantia_hasta', 'enlace'];
$$;

-- ---------------------------------------------------------------------------
-- Notificaciones internas (por usuario)
-- ---------------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('repair_assigned', 'low_stock', 'message_failed', 'whatsapp_error')),
  title       text not null check (char_length(title) between 1 and 160),
  body        text check (char_length(body) <= 500),
  link        text check (link ~ '^/[A-Za-z0-9/_?=&.-]*$' and char_length(link) <= 200),
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, tenant_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id, tenant_id) where read_at is null;

/** Crea una notificación para cada miembro activo con el permiso (menos p_except). */
create or replace function public.notify_members(
  p_tenant uuid, p_permission text, p_kind text, p_title text, p_body text, p_link text, p_except uuid default null
)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (tenant_id, user_id, kind, title, body, link)
  select p_tenant, m.user_id, p_kind, left(p_title, 160), left(p_body, 500), p_link
    from public.tenant_members m
    join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = p_permission
   where m.tenant_id = p_tenant and m.status = 'active' and m.user_id is distinct from p_except;
$$;

create or replace function public.mark_notifications_read(p_tenant uuid, p_ids uuid[] default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.notifications set read_at = now()
   where tenant_id = p_tenant and user_id = auth.uid() and read_at is null
     and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

/** Aviso al técnico asignado a una orden (si no se asignó a sí mismo). */
create or replace function public.repair_orders_notify_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.technician_id is not null
     and (tg_op = 'INSERT' or new.technician_id is distinct from old.technician_id)
     and new.technician_id is distinct from auth.uid()
     and exists (select 1 from public.tenant_members m
                  where m.tenant_id = new.tenant_id and m.user_id = new.technician_id and m.status = 'active') then
    insert into public.notifications (tenant_id, user_id, kind, title, body, link)
    values (new.tenant_id, new.technician_id, 'repair_assigned',
            'Te asignaron la orden ' || new.order_number,
            left(new.reported_issue, 200), '/repairs/' || new.id);
  end if;
  return null;
end;
$$;
create trigger repair_orders_notify_assignment after insert or update of technician_id on public.repair_orders
  for each row execute function public.repair_orders_notify_assignment();

/** Aviso a quienes gestionan inventario cuando un producto cruza el stock mínimo. */
create or replace function public.products_notify_low_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.low_stock and not old.low_stock and new.is_active then
    perform public.notify_members(new.tenant_id, 'inventory:write', 'low_stock',
      'Stock bajo: ' || new.name,
      'Quedan ' || trim(to_char(new.stock, 'FM999999990.##')) || ' (mínimo ' || trim(to_char(new.min_stock, 'FM999999990.##')) || ').',
      '/inventory/' || new.id, null);
  end if;
  return null;
end;
$$;
create trigger products_notify_low_stock after update of stock, min_stock on public.products
  for each row execute function public.products_notify_low_stock();

-- ---------------------------------------------------------------------------
-- Cuenta de WhatsApp Business (Cloud API) por negocio
-- ---------------------------------------------------------------------------
create table public.whatsapp_accounts (
  tenant_id               uuid primary key references public.tenants (id) on delete cascade,
  phone_number_id         text not null check (phone_number_id ~ '^[0-9]{5,30}$'),
  business_account_id     text check (business_account_id ~ '^[0-9]{5,30}$'),
  -- Cifrado por el servidor (AES-256-GCM). Ningún rol de usuario puede leerlo.
  access_token_ciphertext text not null check (char_length(access_token_ciphertext) between 20 and 4000),
  status                  text not null default 'pending' check (status in ('pending', 'connected', 'error')),
  display_phone           text check (char_length(display_phone) <= 40),
  verified_name           text check (char_length(verified_name) <= 120),
  last_error              text check (char_length(last_error) <= 500),
  last_checked_at         timestamptz,
  updated_by              uuid references auth.users (id) on delete set null,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create trigger whatsapp_accounts_updated_at before update on public.whatsapp_accounts
  for each row execute function public.set_updated_at();

create or replace function public.whatsapp_connected(p_tenant uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.whatsapp_accounts where tenant_id = p_tenant and status = 'connected');
$$;

/** Guarda (o reemplaza) la cuenta. Queda 'pending' hasta que el servidor la verifique. */
create or replace function public.save_whatsapp_account(p_tenant uuid, p_phone_number_id text, p_business_account_id text, p_ciphertext text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_can(p_tenant, 'settings:manage');
  insert into public.whatsapp_accounts (tenant_id, phone_number_id, business_account_id, access_token_ciphertext, status, updated_by)
  values (p_tenant, trim(p_phone_number_id), nullif(trim(p_business_account_id), ''), p_ciphertext, 'pending', auth.uid())
  on conflict (tenant_id) do update set
    phone_number_id = excluded.phone_number_id,
    business_account_id = excluded.business_account_id,
    access_token_ciphertext = excluded.access_token_ciphertext,
    status = 'pending', display_phone = null, verified_name = null, last_error = null, last_checked_at = null,
    updated_by = auth.uid();
  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, new_data)
  values (p_tenant, auth.uid(), 'whatsapp_saved', 'whatsapp_accounts', p_tenant::text,
          jsonb_build_object('phone_number_id', trim(p_phone_number_id)));
end;
$$;

/** Desconecta WhatsApp: borra la cuenta y cancela los envíos pendientes. */
create or replace function public.disconnect_whatsapp(p_tenant uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_can(p_tenant, 'settings:manage');
  delete from public.whatsapp_accounts where tenant_id = p_tenant;
  update public.automation_jobs set status = 'canceled', last_error = 'whatsapp_disconnected', locked_until = null
   where tenant_id = p_tenant and status = 'pending';
  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id)
  values (p_tenant, auth.uid(), 'whatsapp_disconnected', 'whatsapp_accounts', p_tenant::text);
end;
$$;

-- Solo clave de servicio: credenciales cifradas y resultado de la verificación.
create or replace function public.whatsapp_credentials(p_tenant uuid)
returns table (phone_number_id text, access_token_ciphertext text, status text)
language sql stable security definer set search_path = '' as $$
  select a.phone_number_id, a.access_token_ciphertext, a.status from public.whatsapp_accounts a where a.tenant_id = p_tenant;
$$;

create or replace function public.set_whatsapp_status(
  p_tenant uuid, p_status text, p_display_phone text default null, p_verified_name text default null, p_error text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_prev text;
begin
  select status into v_prev from public.whatsapp_accounts where tenant_id = p_tenant for update;
  if not found then raise exception 'not_found'; end if;
  update public.whatsapp_accounts set
    status = p_status,
    display_phone = case when p_status = 'connected' then left(p_display_phone, 40) else display_phone end,
    verified_name = case when p_status = 'connected' then left(p_verified_name, 120) else verified_name end,
    last_error = case when p_status = 'connected' then null else left(p_error, 500) end,
    last_checked_at = now()
  where tenant_id = p_tenant;
  if p_status = 'error' and v_prev = 'connected' then
    perform public.notify_members(p_tenant, 'settings:manage', 'whatsapp_error', 'WhatsApp dejó de funcionar',
      left(coalesce(p_error, 'La API de WhatsApp rechazó las credenciales.'), 500), '/settings/whatsapp', null);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Plantillas de mensajes
-- ---------------------------------------------------------------------------
create table public.message_templates (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  key               text check (key ~ '^[a-z_]{2,40}$'), -- plantillas del sistema
  name              text not null check (char_length(name) between 2 and 80),
  body              text not null check (char_length(body) between 2 and 1024),
  -- Si se completa, se envía como plantilla aprobada de Meta (fuera de la ventana de 24 h);
  -- sus parámetros {{1}}, {{2}}… son las variables del cuerpo en orden de aparición.
  wa_template_name  text check (wa_template_name ~ '^[a-z0-9_]{1,512}$'),
  wa_language       text not null default 'es_AR' check (wa_language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
  active            boolean not null default true,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (tenant_id, key),
  unique (tenant_id, name)
);
create trigger message_templates_updated_at before update on public.message_templates
  for each row execute function public.set_updated_at();

create or replace function public.message_templates_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
  if tg_op = 'UPDATE' and new.key is distinct from old.key then raise exception 'template_key_immutable'; end if;
  if exists (select 1 from regexp_matches(new.body, '\{\{\s*([^}\s]*)\s*\}\}', 'g') m
              where m[1] <> all (public.template_variables())) then
    raise exception 'template_unknown_variable';
  end if;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, auth.uid()); end if;
  return new;
end;
$$;
create trigger message_templates_before_write before insert or update on public.message_templates
  for each row execute function public.message_templates_before_write();

-- ---------------------------------------------------------------------------
-- Reglas de automatización
-- ---------------------------------------------------------------------------
create table public.automation_rules (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  key             text check (key ~ '^[a-z_]{2,40}$'), -- reglas del sistema
  name            text not null check (char_length(name) between 2 and 80),
  event           text not null check (event in ('repair_status_changed', 'repair_ready_reminder', 'warranty_expiring')),
  status_filter   text check (status_filter in ('received', 'diagnosing', 'quote_sent', 'awaiting_approval', 'awaiting_parts',
                                                'repairing', 'testing', 'ready', 'delivered', 'canceled')),
  days            integer check (days between 1 and 365),
  delay_minutes   integer not null default 0 check (delay_minutes between 0 and 10080),
  template_id     uuid not null references public.message_templates (id) on delete restrict,
  enabled         boolean not null default false,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (tenant_id, key),
  check ((event = 'repair_status_changed' and status_filter is not null and days is null)
      or (event <> 'repair_status_changed' and status_filter is null and days is not null))
);
create index automation_rules_event_idx on public.automation_rules (tenant_id, event) where enabled;
create trigger automation_rules_updated_at before update on public.automation_rules
  for each row execute function public.set_updated_at();

create or replace function public.automation_rules_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
  if tg_op = 'UPDATE' and (new.key is distinct from old.key or (old.key is not null and new.event <> old.event)) then
    raise exception 'rule_key_immutable';
  end if;
  if not exists (select 1 from public.message_templates t where t.id = new.template_id and t.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if tg_op = 'INSERT' then new.created_by := coalesce(new.created_by, auth.uid()); end if;
  return new;
end;
$$;
create trigger automation_rules_before_write before insert or update on public.automation_rules
  for each row execute function public.automation_rules_before_write();

create or replace function public.automation_rules_before_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.key is not null then raise exception 'system_rule'; end if;
  return old;
end;
$$;
create trigger automation_rules_before_delete before delete on public.automation_rules
  for each row execute function public.automation_rules_before_delete();

-- ---------------------------------------------------------------------------
-- Cola de envíos y registro de mensajes
-- ---------------------------------------------------------------------------
create table public.automation_jobs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  rule_id          uuid references public.automation_rules (id) on delete set null,
  template_id      uuid not null references public.message_templates (id) on delete restrict,
  event            text not null check (event in ('repair_status_changed', 'repair_ready_reminder', 'warranty_expiring', 'manual')),
  repair_order_id  uuid references public.repair_orders (id) on delete cascade,
  customer_id      uuid not null references public.customers (id) on delete cascade,
  warranty_id      uuid references public.warranties (id) on delete cascade,
  dedupe_key       text not null check (char_length(dedupe_key) <= 200),
  status           text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed', 'skipped', 'canceled')),
  run_at           timestamptz not null default now(),
  attempts         integer not null default 0 check (attempts >= 0),
  max_attempts     integer not null default 5 check (max_attempts between 1 and 10),
  locked_until     timestamptz,
  last_error       text check (char_length(last_error) <= 500),
  created_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, dedupe_key)
);
create index automation_jobs_due_idx on public.automation_jobs (run_at) where status in ('pending', 'processing');
create index automation_jobs_tenant_idx on public.automation_jobs (tenant_id, created_at desc);
create index automation_jobs_order_idx on public.automation_jobs (repair_order_id) where repair_order_id is not null;
create trigger automation_jobs_updated_at before update on public.automation_jobs
  for each row execute function public.set_updated_at();

/** Mensajes aceptados por el proveedor y su estado de entrega (actualizado por webhook). */
create table public.message_logs (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants (id) on delete cascade,
  job_id               uuid references public.automation_jobs (id) on delete set null,
  customer_id          uuid references public.customers (id) on delete set null,
  repair_order_id      uuid references public.repair_orders (id) on delete set null,
  channel              text not null default 'whatsapp' check (channel in ('whatsapp')),
  to_phone             text not null check (to_phone ~ '^[0-9]{8,15}$'),
  body                 text not null check (char_length(body) <= 4096),
  provider_message_id  text not null unique check (char_length(provider_message_id) <= 200),
  status               text not null default 'sent' check (status in ('sent', 'delivered', 'read', 'failed')),
  error                text check (char_length(error) <= 500),
  sent_at              timestamptz not null default now(),
  status_at            timestamptz not null default now()
);
create index message_logs_tenant_idx on public.message_logs (tenant_id, sent_at desc);
create index message_logs_order_idx on public.message_logs (repair_order_id) where repair_order_id is not null;

/** Teléfono de contacto de la orden (o del cliente) en formato WhatsApp, si se puede escribir al cliente. */
create or replace function public.automation_recipient(p_order uuid, p_customer uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when c.contact_preference = 'none' or c.archived_at is not null then null
              else coalesce(public.whatsapp_number(o.contact_phone), public.whatsapp_number(c.phone)) end
    from public.customers c
    left join public.repair_orders o on o.id = p_order
   where c.id = p_customer;
$$;

/** Encola los mensajes de las reglas "cambio de estado" activas (trigger sobre el historial). */
create or replace function public.repair_status_history_enqueue()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_customer uuid;
begin
  if not public.whatsapp_connected(new.tenant_id) or public.tenant_access(new.tenant_id) <> 'full' then
    return null;
  end if;
  select customer_id into v_customer from public.repair_orders where id = new.repair_order_id;
  if public.automation_recipient(new.repair_order_id, v_customer) is null then return null; end if;

  insert into public.automation_jobs (tenant_id, rule_id, template_id, event, repair_order_id, customer_id, dedupe_key, run_at)
  select new.tenant_id, r.id, r.template_id, r.event, new.repair_order_id, v_customer,
         'status:' || r.id || ':' || new.id, now() + make_interval(mins => r.delay_minutes)
    from public.automation_rules r
    join public.message_templates t on t.id = r.template_id and t.active
   where r.tenant_id = new.tenant_id and r.enabled and r.event = 'repair_status_changed' and r.status_filter = new.to_status
  on conflict (tenant_id, dedupe_key) do nothing;
  return null;
end;
$$;
create trigger repair_status_history_enqueue after insert on public.repair_status_history
  for each row execute function public.repair_status_history_enqueue();

/**
 * Reglas programadas (las llama el worker en cada ejecución). Idempotente:
 * cada orden/garantía recibe un solo mensaje por regla.
 */
create or replace function public.enqueue_scheduled_automations()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_a integer; v_b integer;
begin
  -- Equipo listo y no retirado después de N días (una vez por cada vez que quedó listo)
  insert into public.automation_jobs (tenant_id, rule_id, template_id, event, repair_order_id, customer_id, dedupe_key)
  select r.tenant_id, r.id, r.template_id, r.event, o.id, o.customer_id, 'ready_reminder:' || r.id || ':' || h.id
    from public.automation_rules r
    join public.message_templates t on t.id = r.template_id and t.active
    join public.whatsapp_accounts w on w.tenant_id = r.tenant_id and w.status = 'connected'
    join public.repair_orders o on o.tenant_id = r.tenant_id and o.status = 'ready'
    join lateral (select hh.id, hh.created_at from public.repair_status_history hh
                   where hh.repair_order_id = o.id and hh.to_status = 'ready'
                   order by hh.created_at desc, hh.id desc limit 1) h on true
   where r.enabled and r.event = 'repair_ready_reminder'
     and h.created_at <= now() - make_interval(days => r.days)
     and public.tenant_access(r.tenant_id) = 'full'
     and public.automation_recipient(o.id, o.customer_id) is not null
  on conflict (tenant_id, dedupe_key) do nothing;
  get diagnostics v_a = row_count;

  -- Garantías que vencen dentro de N días
  insert into public.automation_jobs (tenant_id, rule_id, template_id, event, repair_order_id, customer_id, warranty_id, dedupe_key)
  select r.tenant_id, r.id, r.template_id, r.event, o.id, o.customer_id, wa.id, 'warranty:' || r.id || ':' || wa.id
    from public.automation_rules r
    join public.message_templates t on t.id = r.template_id and t.active
    join public.whatsapp_accounts w on w.tenant_id = r.tenant_id and w.status = 'connected'
    join public.warranties wa on wa.tenant_id = r.tenant_id and wa.status = 'active'
    join public.repair_orders o on o.id = wa.repair_order_id
   where r.enabled and r.event = 'warranty_expiring'
     and wa.ends_at > now() and wa.ends_at <= now() + make_interval(days => r.days)
     and public.tenant_access(r.tenant_id) = 'full'
     and public.automation_recipient(o.id, o.customer_id) is not null
  on conflict (tenant_id, dedupe_key) do nothing;
  get diagnostics v_b = row_count;
  return v_a + v_b;
end;
$$;

/**
 * Toma trabajos vencidos (o abandonados por un worker caído) sin bloquear a
 * otros workers. Cada toma cuenta como un intento.
 */
create or replace function public.claim_automation_jobs(p_limit integer default 20, p_ids uuid[] default null)
returns setof public.automation_jobs
language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.automation_jobs j set
    status = 'processing', attempts = j.attempts + 1, locked_until = now() + interval '5 minutes'
  where j.id in (
    select x.id from public.automation_jobs x
     where ((x.status = 'pending' and x.run_at <= now())
         or (x.status = 'processing' and x.locked_until < now()))
       and (p_ids is null or x.id = any (p_ids))
     order by x.run_at
     limit least(greatest(coalesce(p_limit, 20), 1), 100)
     for update skip locked)
  returning j.*;
end;
$$;

/** Datos para armar el mensaje de un trabajo tomado (solo el worker). */
create or replace function public.automation_job_context(p_job uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'job', jsonb_build_object('id', j.id, 'tenant_id', j.tenant_id, 'event', j.event, 'attempts', j.attempts,
                              'max_attempts', j.max_attempts, 'repair_order_id', j.repair_order_id),
    'tenant', jsonb_build_object('name', t.name, 'phone', t.phone,
                                 'address', concat_ws(', ', t.address, t.city), 'timezone', t.timezone,
                                 'currency', t.currency, 'access', public.tenant_access(t.id)),
    'customer', jsonb_build_object('name', c.full_name),
    'to', public.automation_recipient(j.repair_order_id, j.customer_id),
    'order', case when o.id is not null then jsonb_build_object(
      'id', o.id, 'number', o.order_number, 'status', o.status,
      'device', trim(d.brand || ' ' || d.model),
      'quoted_price', o.quoted_price, 'final_price', o.final_price, 'amount_paid', o.amount_paid,
      'estimated_delivery_at', o.estimated_delivery_at) end,
    'warranty_ends_at', coalesce(wj.ends_at, wo.ends_at),
    'template', jsonb_build_object('body', tp.body, 'wa_template_name', tp.wa_template_name,
                                   'wa_language', tp.wa_language, 'active', tp.active)
  )
  from public.automation_jobs j
  join public.tenants t on t.id = j.tenant_id
  join public.customers c on c.id = j.customer_id
  join public.message_templates tp on tp.id = j.template_id
  left join public.repair_orders o on o.id = j.repair_order_id
  left join public.devices d on d.id = o.device_id
  left join public.warranties wj on wj.id = j.warranty_id
  left join public.warranties wo on wo.repair_order_id = j.repair_order_id
  where j.id = p_job;
$$;

/** Espera antes del reintento n (1 min, 5 min, 30 min, 2 h, 6 h). Espejo de retryDelayMinutes(). */
create or replace function public.automation_retry_delay(p_attempt integer)
returns interval language sql immutable set search_path = '' as $$
  select make_interval(mins => (array[1, 5, 30, 120, 360])[least(greatest(p_attempt, 1), 5)]);
$$;

/**
 * Resultado de un envío (solo el worker).
 *   sent    → registra el mensaje y cierra el trabajo.
 *   retry   → vuelve a la cola con espera creciente; al agotar intentos, 'failed'.
 *   failed  → error definitivo (p. ej. número inválido).
 *   skipped → no corresponde enviar (cliente sin teléfono, negocio sin acceso…).
 */
create or replace function public.complete_automation_job(
  p_job uuid, p_outcome text, p_error text default null,
  p_provider_message_id text default null, p_to text default null, p_body text default null
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_j public.automation_jobs%rowtype;
  v_status text;
  v_order text;
begin
  select * into v_j from public.automation_jobs where id = p_job for update;
  if not found then raise exception 'not_found'; end if;
  if v_j.status <> 'processing' then raise exception 'job_not_processing'; end if;

  if p_outcome = 'sent' then
    if p_provider_message_id is null or p_to is null or p_body is null then raise exception 'invalid_outcome'; end if;
    insert into public.message_logs (tenant_id, job_id, customer_id, repair_order_id, to_phone, body, provider_message_id)
    values (v_j.tenant_id, v_j.id, v_j.customer_id, v_j.repair_order_id, p_to, left(p_body, 4096), p_provider_message_id)
    on conflict (provider_message_id) do nothing;
    v_status := 'sent';
  elsif p_outcome = 'retry' then
    v_status := case when v_j.attempts >= v_j.max_attempts then 'failed' else 'pending' end;
  elsif p_outcome in ('failed', 'skipped') then
    v_status := p_outcome;
  else
    raise exception 'invalid_outcome';
  end if;

  update public.automation_jobs set
    status = v_status,
    locked_until = null,
    last_error = case when v_status = 'sent' then null else left(p_error, 500) end,
    run_at = case when v_status = 'pending' then now() + public.automation_retry_delay(v_j.attempts) else run_at end
  where id = p_job;

  if v_status = 'failed' then
    select order_number into v_order from public.repair_orders where id = v_j.repair_order_id;
    perform public.notify_members(v_j.tenant_id, 'automations:manage', 'message_failed',
      'No se pudo enviar un WhatsApp' || coalesce(' (orden ' || v_order || ')', ''),
      left(coalesce(p_error, 'Error desconocido'), 500), '/automations/messages?status=failed', null);
  end if;
  return v_status;
end;
$$;

/** Estado de entrega informado por el webhook de WhatsApp (solo avanza; 'failed' siempre se registra). */
create or replace function public.record_message_status(p_provider_message_id text, p_status text, p_error text default null, p_at timestamptz default now())
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_log public.message_logs%rowtype;
  v_rank constant jsonb := '{"sent": 1, "delivered": 2, "read": 3}';
begin
  if p_status not in ('sent', 'delivered', 'read', 'failed') then return false; end if;
  select * into v_log from public.message_logs where provider_message_id = p_provider_message_id for update;
  if not found then return false; end if;
  if p_status = 'failed' then
    if v_log.status = 'failed' then return false; end if;
    update public.message_logs set status = 'failed', error = left(coalesce(p_error, 'Entrega fallida'), 500), status_at = coalesce(p_at, now())
     where id = v_log.id;
    perform public.notify_members(v_log.tenant_id, 'automations:manage', 'message_failed',
      'WhatsApp no entregado', left(coalesce(p_error, 'El mensaje no se pudo entregar.'), 500), '/automations/messages', null);
    return true;
  end if;
  if v_log.status = 'failed' or (v_rank ->> p_status)::int <= (v_rank ->> v_log.status)::int then return false; end if;
  update public.message_logs set status = p_status, status_at = coalesce(p_at, now()) where id = v_log.id;
  return true;
end;
$$;

-- Acciones de usuarios sobre la cola ------------------------------------------

/** Envío manual de una plantilla al cliente de una orden. Devuelve el id del trabajo. */
create or replace function public.enqueue_manual_message(p_order uuid, p_template uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_id uuid;
begin
  select * into v_o from public.repair_orders where id = p_order;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'messages:send');
  if not exists (select 1 from public.message_templates where id = p_template and tenant_id = v_o.tenant_id and active) then
    raise exception 'invalid_reference';
  end if;
  if not public.whatsapp_connected(v_o.tenant_id) then raise exception 'whatsapp_not_connected'; end if;
  if public.automation_recipient(p_order, v_o.customer_id) is null then raise exception 'customer_not_reachable'; end if;
  insert into public.automation_jobs (tenant_id, template_id, event, repair_order_id, customer_id, dedupe_key, max_attempts, created_by)
  values (v_o.tenant_id, p_template, 'manual', p_order, v_o.customer_id, 'manual:' || gen_random_uuid(), 3, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.retry_automation_job(p_job uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_j public.automation_jobs%rowtype;
begin
  select * into v_j from public.automation_jobs where id = p_job for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_j.tenant_id, 'messages:send');
  if v_j.status not in ('failed', 'skipped', 'canceled') then raise exception 'job_not_retryable'; end if;
  if not public.whatsapp_connected(v_j.tenant_id) then raise exception 'whatsapp_not_connected'; end if;
  update public.automation_jobs set status = 'pending', attempts = 0, run_at = now(), locked_until = null where id = p_job;
end;
$$;

create or replace function public.cancel_automation_job(p_job uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_j public.automation_jobs%rowtype;
begin
  select * into v_j from public.automation_jobs where id = p_job for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_j.tenant_id, 'messages:send');
  if v_j.status <> 'pending' then raise exception 'job_not_pending'; end if;
  update public.automation_jobs set status = 'canceled', last_error = 'canceled_by_user' where id = p_job;
end;
$$;

-- ---------------------------------------------------------------------------
-- Portal del cliente
-- ---------------------------------------------------------------------------
create table public.portal_tokens (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  repair_order_id  uuid not null references public.repair_orders (id) on delete cascade,
  token_hash       text not null unique,
  expires_at       timestamptz not null,
  revoked_at       timestamptz,
  revoked_by       uuid references auth.users (id) on delete set null,
  view_count       integer not null default 0,
  last_viewed_at   timestamptz,
  created_by       uuid references auth.users (id) on delete set null, -- null = generado por una automatización
  created_at       timestamptz not null default now()
);
create index portal_tokens_order_idx on public.portal_tokens (repair_order_id, created_at desc);

/** Interna: crea el token y devuelve el valor en claro (no se guarda). */
create or replace function public.portal_token_insert(p_order uuid, p_days integer, p_user uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := public.random_token();
  v_tenant uuid;
begin
  if p_days is null or p_days not between 1 and 180 then raise exception 'invalid_days'; end if;
  select tenant_id into v_tenant from public.repair_orders where id = p_order;
  if v_tenant is null then raise exception 'not_found'; end if;
  insert into public.portal_tokens (tenant_id, repair_order_id, token_hash, expires_at, created_by)
  values (v_tenant, p_order, public.hash_token(v_token), now() + make_interval(days => p_days), p_user);
  return v_token;
end;
$$;

create or replace function public.create_portal_link(p_order uuid, p_days integer default 30)
returns text language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.repair_orders where id = p_order;
  if v_tenant is null then raise exception 'not_found'; end if;
  perform public.assert_can(v_tenant, 'repairs:write');
  return public.portal_token_insert(p_order, p_days, auth.uid());
end;
$$;

/** Para el worker: enlace incluido en un mensaje automático. */
create or replace function public.issue_portal_token(p_order uuid, p_days integer default 30)
returns text language sql security definer set search_path = '' as $$
  select public.portal_token_insert(p_order, p_days, null);
$$;

create or replace function public.revoke_portal_link(p_link uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.portal_tokens where id = p_link;
  if v_tenant is null then raise exception 'not_found'; end if;
  perform public.assert_can(v_tenant, 'repairs:write');
  update public.portal_tokens set revoked_at = now(), revoked_by = auth.uid() where id = p_link and revoked_at is null;
end;
$$;

/**
 * Vista pública de una orden por token. Devuelve null si el token no existe,
 * venció, fue revocado o el negocio está suspendido (misma respuesta en todos
 * los casos). No incluye IMEI, notas, diagnóstico interno ni técnico.
 */
create or replace function public.portal_order(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pt public.portal_tokens%rowtype;
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9]{32,128}$' then return null; end if;
  select * into v_pt from public.portal_tokens
   where token_hash = public.hash_token(p_token) and revoked_at is null and expires_at > now();
  if not found then return null; end if;

  select jsonb_build_object(
    'business', jsonb_build_object('name', t.name, 'phone', t.phone, 'email', t.email,
                                   'address', concat_ws(', ', t.address, t.city, t.province), 'timezone', t.timezone),
    'customer_first_name', split_part(c.full_name, ' ', 1),
    'order', jsonb_build_object(
      'number', o.order_number, 'status', o.status, 'received_at', o.received_at,
      'estimated_delivery_at', o.estimated_delivery_at, 'delivered_at', o.delivered_at,
      'device', trim(d.brand || ' ' || d.model || coalesce(' · ' || d.color, '')),
      'reported_issue', o.reported_issue,
      'quoted_price', o.quoted_price, 'final_price', o.final_price, 'amount_paid', o.amount_paid,
      'balance', greatest(coalesce(o.final_price, 0) - o.amount_paid, 0)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.created_at) order by h.created_at, h.id)
                           from public.repair_status_history h where h.repair_order_id = o.id), '[]'::jsonb),
    'warranty', (select jsonb_build_object('starts_at', w.starts_at, 'ends_at', w.ends_at, 'status', w.status, 'conditions', w.conditions)
                   from public.warranties w where w.repair_order_id = o.id),
    'expires_at', v_pt.expires_at
  ) into v_result
  from public.repair_orders o
  join public.tenants t on t.id = o.tenant_id and t.status = 'active'
  join public.customers c on c.id = o.customer_id
  join public.devices d on d.id = o.device_id
  where o.id = v_pt.repair_order_id;

  if v_result is not null then
    update public.portal_tokens set view_count = view_count + 1, last_viewed_at = now() where id = v_pt.id;
  end if;
  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Plantillas y reglas por defecto (negocios nuevos y existentes)
-- ---------------------------------------------------------------------------
create or replace function public.seed_automation_defaults(p_tenant uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.message_templates (tenant_id, key, name, body) values
    (p_tenant, 'received', 'Orden recibida',
     'Hola {{cliente}}, recibimos tu {{equipo}} en {{negocio}}. Tu número de orden es {{orden}}. Podés seguir el estado acá: {{enlace}}'),
    (p_tenant, 'quote', 'Presupuesto listo',
     'Hola {{cliente}}, el presupuesto para tu {{equipo}} (orden {{orden}}) es de {{presupuesto}}. Respondé este mensaje para aprobarlo. Detalle: {{enlace}}'),
    (p_tenant, 'ready', 'Listo para retirar',
     'Hola {{cliente}}, tu {{equipo}} ya está listo para retirar en {{negocio}} ({{direccion_negocio}}). Saldo a pagar: {{saldo}}. Orden {{orden}}.'),
    (p_tenant, 'delivered', 'Entregado',
     'Gracias por confiar en {{negocio}}, {{cliente}}. Tu {{equipo}} tiene garantía hasta el {{garantia_hasta}}. Ante cualquier consulta escribinos.'),
    (p_tenant, 'ready_reminder', 'Recordatorio de retiro',
     'Hola {{cliente}}, te recordamos que tu {{equipo}} (orden {{orden}}) está listo para retirar en {{negocio}}.'),
    (p_tenant, 'warranty_expiring', 'Garantía por vencer',
     'Hola {{cliente}}, la garantía de la reparación de tu {{equipo}} (orden {{orden}}) vence el {{garantia_hasta}}. Si notás algún problema, acercate antes de esa fecha.')
  on conflict (tenant_id, key) do nothing;

  insert into public.automation_rules (tenant_id, key, name, event, status_filter, days, template_id, enabled)
  select p_tenant, x.key, x.name, x.event, x.status_filter, x.days,
         (select id from public.message_templates where tenant_id = p_tenant and key = x.template_key), x.enabled
    from (values
      ('on_received', 'Aviso de orden recibida', 'repair_status_changed', 'received', null::integer, 'received', true),
      ('on_quote', 'Aviso de presupuesto', 'repair_status_changed', 'quote_sent', null, 'quote', false),
      ('on_ready', 'Aviso de equipo listo', 'repair_status_changed', 'ready', null, 'ready', true),
      ('on_delivered', 'Agradecimiento y garantía', 'repair_status_changed', 'delivered', null, 'delivered', false),
      ('ready_reminder', 'Recordatorio de retiro', 'repair_ready_reminder', null, 3, 'ready_reminder', false),
      ('warranty_expiring', 'Garantía por vencer', 'warranty_expiring', null, 7, 'warranty_expiring', false)
    ) as x(key, name, event, status_filter, days, template_key, enabled)
  on conflict (tenant_id, key) do nothing;
end;
$$;

create or replace function public.tenants_seed_automations()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.seed_automation_defaults(new.id);
  return null;
end;
$$;
create trigger tenants_seed_automations after insert on public.tenants
  for each row execute function public.tenants_seed_automations();

do $$
declare v uuid;
begin
  for v in select id from public.tenants loop perform public.seed_automation_defaults(v); end loop;
end $$;

-- ---------------------------------------------------------------------------
-- RLS y privilegios
-- ---------------------------------------------------------------------------
alter table public.notifications enable row level security;
alter table public.whatsapp_accounts enable row level security;
alter table public.message_templates enable row level security;
alter table public.automation_rules enable row level security;
alter table public.automation_jobs enable row level security;
alter table public.message_logs enable row level security;
alter table public.portal_tokens enable row level security;

create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid() and tenant_id in (select public.my_member_tenants()));

create policy whatsapp_accounts_select on public.whatsapp_accounts for select to authenticated
  using (tenant_id in (select public.my_member_tenants()));

create policy message_templates_select on public.message_templates for select to authenticated
  using (tenant_id in (select public.my_tenants('automations:manage')) or tenant_id in (select public.my_tenants('messages:send')));
create policy message_templates_insert on public.message_templates for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('automations:manage')) and key is null);
create policy message_templates_update on public.message_templates for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('automations:manage')))
  with check (tenant_id in (select public.my_writable_tenants('automations:manage')));

create policy automation_rules_select on public.automation_rules for select to authenticated
  using (tenant_id in (select public.my_tenants('automations:manage')));
create policy automation_rules_insert on public.automation_rules for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('automations:manage')) and key is null);
create policy automation_rules_update on public.automation_rules for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('automations:manage')))
  with check (tenant_id in (select public.my_writable_tenants('automations:manage')));
create policy automation_rules_delete on public.automation_rules for delete to authenticated
  using (tenant_id in (select public.my_writable_tenants('automations:manage')));

create policy automation_jobs_select on public.automation_jobs for select to authenticated
  using (tenant_id in (select public.my_tenants('automations:manage')) or tenant_id in (select public.my_tenants('messages:send')));
create policy message_logs_select on public.message_logs for select to authenticated
  using (tenant_id in (select public.my_tenants('automations:manage')) or tenant_id in (select public.my_tenants('messages:send')));

create policy portal_tokens_select on public.portal_tokens for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));

revoke all on table public.notifications, public.whatsapp_accounts, public.message_templates, public.automation_rules,
  public.automation_jobs, public.message_logs, public.portal_tokens
from public, anon, authenticated;

grant select on public.notifications to authenticated;
-- El token cifrado no se puede leer desde ningún rol de usuario.
grant select (tenant_id, phone_number_id, business_account_id, status, display_phone, verified_name, last_error,
              last_checked_at, updated_by, created_at, updated_at) on public.whatsapp_accounts to authenticated;
grant select on public.message_templates to authenticated;
grant insert (tenant_id, name, body, wa_template_name, wa_language, active) on public.message_templates to authenticated;
grant update (name, body, wa_template_name, wa_language, active) on public.message_templates to authenticated;
grant select, delete on public.automation_rules to authenticated;
grant insert (tenant_id, name, event, status_filter, days, delay_minutes, template_id, enabled) on public.automation_rules to authenticated;
grant update (name, status_filter, days, delay_minutes, template_id, enabled) on public.automation_rules to authenticated;
grant select on public.automation_jobs, public.message_logs to authenticated;
grant select (id, tenant_id, repair_order_id, expires_at, revoked_at, revoked_by, view_count, last_viewed_at, created_by, created_at)
  on public.portal_tokens to authenticated;

revoke all on function
  public.whatsapp_number(text), public.template_variables(),
  public.notify_members(uuid, text, text, text, text, text, uuid), public.mark_notifications_read(uuid, uuid[]),
  public.repair_orders_notify_assignment(), public.products_notify_low_stock(),
  public.whatsapp_connected(uuid), public.save_whatsapp_account(uuid, text, text, text), public.disconnect_whatsapp(uuid),
  public.whatsapp_credentials(uuid), public.set_whatsapp_status(uuid, text, text, text, text),
  public.message_templates_before_write(), public.automation_rules_before_write(), public.automation_rules_before_delete(),
  public.automation_recipient(uuid, uuid), public.repair_status_history_enqueue(), public.enqueue_scheduled_automations(),
  public.claim_automation_jobs(integer, uuid[]), public.automation_job_context(uuid), public.automation_retry_delay(integer),
  public.complete_automation_job(uuid, text, text, text, text, text), public.record_message_status(text, text, text, timestamptz),
  public.enqueue_manual_message(uuid, uuid), public.retry_automation_job(uuid), public.cancel_automation_job(uuid),
  public.portal_token_insert(uuid, integer, uuid), public.create_portal_link(uuid, integer), public.issue_portal_token(uuid, integer),
  public.revoke_portal_link(uuid), public.portal_order(text),
  public.seed_automation_defaults(uuid), public.tenants_seed_automations()
from public, anon, authenticated;

-- Usuarios (cada función valida permisos por dentro)
grant execute on function
  public.whatsapp_number(text), public.template_variables(), public.mark_notifications_read(uuid, uuid[]),
  public.whatsapp_connected(uuid), public.save_whatsapp_account(uuid, text, text, text), public.disconnect_whatsapp(uuid),
  public.enqueue_manual_message(uuid, uuid), public.retry_automation_job(uuid), public.cancel_automation_job(uuid),
  public.create_portal_link(uuid, integer), public.revoke_portal_link(uuid)
to authenticated;

-- Portal público
grant execute on function public.portal_order(text) to anon, authenticated;

-- Worker y webhooks (clave de servicio, solo en el servidor)
grant execute on function
  public.whatsapp_credentials(uuid), public.set_whatsapp_status(uuid, text, text, text, text),
  public.enqueue_scheduled_automations(), public.claim_automation_jobs(integer, uuid[]),
  public.automation_job_context(uuid), public.complete_automation_job(uuid, text, text, text, text, text),
  public.record_message_status(text, text, text, timestamptz), public.issue_portal_token(uuid, integer)
to service_role;

create trigger message_templates_audit after insert or update on public.message_templates for each row execute function public.audit_row();
create trigger automation_rules_audit after insert or update or delete on public.automation_rules for each row execute function public.audit_row();
