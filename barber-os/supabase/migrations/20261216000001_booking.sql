-- =============================================================================
-- BARBER OS — 0008 Fase 2: disponibilidad, reservas públicas, bloqueos,
-- lista de espera, estadísticas de clientes.
-- =============================================================================
-- Reserva pública: el cliente NO tiene cuenta. anon solo puede ejecutar las
-- funciones public_* (SECURITY DEFINER), que exponen únicamente lo necesario
-- (nombres de servicios/barberos y horarios libres; nunca datos de clientes).
-- Cada turno online recibe un token aleatorio (se guarda solo su hash) para
-- consultarlo, cancelarlo o reprogramarlo sin iniciar sesión.
-- Límites anti-abuso aplicados en la base (no evitables desde el cliente).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Ajustes de catálogo y permisos
-- ---------------------------------------------------------------------------
alter table public.services add column deposit_amount numeric(12,2) not null default 0 check (deposit_amount >= 0);
alter table public.appointments add column public_token_hash bytea unique;

-- El barbero puede dar de alta clientes (walk-ins). Solo ve/edita los suyos (RLS).
insert into public.role_permissions (role, permission) values ('barber', 'customers:manage');

-- ---------------------------------------------------------------------------
-- Bloqueos: feriados y cierres (employee_id null = toda la barbería),
-- vacaciones o ausencias de un barbero.
-- ---------------------------------------------------------------------------
create table public.time_off (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  employee_id uuid,
  kind        text not null default 'block' check (kind in ('holiday', 'closure', 'vacation', 'block')),
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  reason      text check (char_length(reason) <= 200),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '120 days'),
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete cascade
);

create index time_off_tenant_idx on public.time_off (tenant_id, starts_at);

-- ---------------------------------------------------------------------------
-- Lista de espera
-- ---------------------------------------------------------------------------
create table public.waitlist_entries (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  service_id    uuid not null,
  employee_id   uuid,
  desired_date  date not null,
  full_name     text not null check (char_length(full_name) between 2 and 120),
  phone         text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  status        text not null default 'waiting' check (status in ('waiting', 'contacted', 'booked', 'cancelled')),
  notes         text check (char_length(notes) <= 500),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (tenant_id, service_id) references public.services (tenant_id, id) on delete cascade,
  foreign key (tenant_id, employee_id) references public.employees (tenant_id, id) on delete set null (employee_id)
);

create index waitlist_tenant_idx on public.waitlist_entries (tenant_id, desired_date, status);

create trigger waitlist_updated_at before update on public.waitlist_entries for each row execute function public.set_updated_at();
create trigger time_off_tenant_immutable before update on public.time_off for each row execute function public.forbid_tenant_change();
create trigger waitlist_tenant_immutable before update on public.waitlist_entries for each row execute function public.forbid_tenant_change();
create trigger time_off_audit after insert or update or delete on public.time_off for each row execute function public.audit_row();
create trigger waitlist_audit after insert or update or delete on public.waitlist_entries for each row execute function public.audit_row();

alter table public.time_off enable row level security;
alter table public.waitlist_entries enable row level security;
revoke all on public.time_off, public.waitlist_entries from anon;
grant select, insert, update, delete on public.time_off, public.waitlist_entries to authenticated;

create policy time_off_select on public.time_off for select to authenticated using (public.is_member(tenant_id));
create policy time_off_write on public.time_off for all to authenticated
  using (public.has_permission(tenant_id, 'schedule:manage')) with check (public.has_permission(tenant_id, 'schedule:manage'));

create policy waitlist_select on public.waitlist_entries for select to authenticated using (public.has_permission(tenant_id, 'appointments:view_all'));
create policy waitlist_update on public.waitlist_entries for update to authenticated
  using (public.has_permission(tenant_id, 'appointments:manage_all')) with check (public.has_permission(tenant_id, 'appointments:manage_all'));

-- ---------------------------------------------------------------------------
-- Ajustes de reserva (tenants.booking_settings) con valores por defecto y
-- límites de seguridad.
-- ---------------------------------------------------------------------------
create or replace function public.booking_setting(p_settings jsonb, p_key text)
returns integer language sql immutable set search_path = '' as $$
  select case p_key
    when 'slot_step_min'        then least(greatest(coalesce((p_settings ->> p_key)::int, 15), 5), 120)
    when 'min_notice_min'       then least(greatest(coalesce((p_settings ->> p_key)::int, 60), 0), 10080)
    when 'max_days_ahead'       then least(greatest(coalesce((p_settings ->> p_key)::int, 30), 1), 180)
    when 'cancel_notice_min'    then least(greatest(coalesce((p_settings ->> p_key)::int, 120), 0), 10080)
    when 'max_active_per_phone' then least(greatest(coalesce((p_settings ->> p_key)::int, 3), 1), 20)
    when 'vip_min_visits'       then least(greatest(coalesce((p_settings ->> p_key)::int, 10), 2), 500)
  end;
$$;

create or replace function public.booking_auto_confirm(p_settings jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce((p_settings ->> 'auto_confirm')::boolean, true);
$$;

-- ---------------------------------------------------------------------------
-- Motor de disponibilidad (núcleo). No se expone directamente.
-- Considera: horario semanal, descansos, bloqueos de barbero y de barbería,
-- turnos activos (con su buffer), anticipación mínima y ventana máxima.
-- ---------------------------------------------------------------------------
create or replace function public.compute_slots(
  p_tenant uuid, p_service uuid, p_employee uuid, p_date date, p_exclude_appointment uuid default null
)
returns table (employee_id uuid, starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_settings jsonb;
  v_today date;
  v_dow smallint;
begin
  select t.timezone, t.booking_settings into v_tz, v_settings from public.tenants t where t.id = p_tenant;
  if v_tz is null then return; end if;
  v_today := (now() at time zone v_tz)::date;
  if p_date is null or p_date < v_today or p_date > v_today + public.booking_setting(v_settings, 'max_days_ahead') then
    return;
  end if;
  v_dow := extract(dow from p_date)::smallint;

  return query
  with svc as (
    select s.duration_min, s.buffer_min from public.services s
    where s.id = p_service and s.tenant_id = p_tenant and s.active
  ),
  emp as (
    select e.id, coalesce(es.custom_duration_min, svc.duration_min) as dur, svc.buffer_min as buf
    from public.employees e
    join public.employee_services es on es.employee_id = e.id and es.service_id = p_service
    cross join svc
    where e.tenant_id = p_tenant and e.active and (p_employee is null or e.id = p_employee)
  ),
  win as (
    select emp.id as emp_id, emp.dur, emp.buf,
           ((p_date + wh.start_time)::timestamp at time zone v_tz) as w_start,
           ((p_date + wh.end_time)::timestamp at time zone v_tz) as w_end
    from emp join public.working_hours wh on wh.employee_id = emp.id and wh.weekday = v_dow
  ),
  cand as (
    select win.emp_id, g as s, g + make_interval(mins => win.dur) as e, win.buf
    from win, generate_series(win.w_start, win.w_end - make_interval(mins => win.dur), make_interval(mins => public.booking_setting(v_settings, 'slot_step_min'))) as g
  )
  select c.emp_id, c.s, c.e
  from cand c
  where c.s >= now() + make_interval(mins => public.booking_setting(v_settings, 'min_notice_min'))
    and not exists (
      select 1 from public.breaks b
      where b.employee_id = c.emp_id and b.weekday = v_dow
        and tstzrange((p_date + b.start_time)::timestamp at time zone v_tz, (p_date + b.end_time)::timestamp at time zone v_tz) && tstzrange(c.s, c.e)
    )
    and not exists (
      select 1 from public.time_off t
      where t.tenant_id = p_tenant and (t.employee_id is null or t.employee_id = c.emp_id)
        and tstzrange(t.starts_at, t.ends_at) && tstzrange(c.s, c.e)
    )
    and not exists (
      select 1 from public.appointments a
      join public.services sa on sa.id = a.service_id
      where a.employee_id = c.emp_id
        and a.status in ('pending', 'confirmed', 'completed')
        and (p_exclude_appointment is null or a.id <> p_exclude_appointment)
        and tstzrange(a.starts_at, a.ends_at + make_interval(mins => sa.buffer_min)) && tstzrange(c.s, c.e + make_interval(mins => c.buf))
    )
  order by c.s, c.emp_id;
end;
$$;

-- Para el personal (agenda interna).
create or replace function public.staff_available_slots(p_tenant uuid, p_service uuid, p_employee uuid, p_date date, p_exclude_appointment uuid default null)
returns table (employee_id uuid, starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_member(p_tenant) then raise exception 'forbidden' using errcode = '42501'; end if;
  return query select * from public.compute_slots(p_tenant, p_service, p_employee, p_date, p_exclude_appointment);
end;
$$;

-- Alta o reutilización de un cliente por teléfono (personal con customers:manage).
create or replace function public.find_or_create_customer(p_tenant uuid, p_name text, p_phone text, p_source text default 'staff')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.has_permission(p_tenant, 'customers:manage') then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into v_id from public.customers where tenant_id = p_tenant and phone = p_phone;
  if v_id is null then
    insert into public.customers (tenant_id, full_name, phone, source)
    values (p_tenant, trim(p_name), p_phone, coalesce(p_source, 'staff'))
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- API pública de reservas
-- ---------------------------------------------------------------------------
create or replace function public.bookable_tenant(p_slug text)
returns public.tenants language sql stable security definer set search_path = '' as $$
  select t.* from public.tenants t
  join public.subscriptions s on s.tenant_id = t.id
  where t.slug = lower(p_slug) and s.status in ('trial', 'active', 'past_due');
$$;

create or replace function public.public_booking_page(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_t public.tenants;
begin
  v_t := public.bookable_tenant(p_slug);
  if v_t.id is null then return null; end if;
  return jsonb_build_object(
    'tenant', jsonb_build_object('name', v_t.name, 'slug', v_t.slug, 'address', v_t.address, 'city', v_t.city,
                                 'phone', v_t.phone, 'timezone', v_t.timezone, 'currency', v_t.currency, 'is_demo', v_t.is_demo,
                                 'logo_path', v_t.logo_path),
    'settings', jsonb_build_object(
      'max_days_ahead', public.booking_setting(v_t.booking_settings, 'max_days_ahead'),
      'cancel_notice_min', public.booking_setting(v_t.booking_settings, 'cancel_notice_min')),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'description', s.description, 'duration_min', s.duration_min,
                                          'price', s.price, 'deposit_amount', s.deposit_amount) order by s.sort_order, s.name)
      from public.services s
      where s.tenant_id = v_t.id and s.active
        and exists (select 1 from public.employee_services es join public.employees e on e.id = es.employee_id
                    where es.service_id = s.id and e.active)
    ), '[]'::jsonb),
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.display_name, 'color', e.color, 'bio', e.bio, 'photo_path', e.photo_path,
                                          'service_ids', (select jsonb_agg(es.service_id) from public.employee_services es where es.employee_id = e.id))
                       order by e.display_name)
      from public.employees e
      where e.tenant_id = v_t.id and e.active and exists (select 1 from public.employee_services es where es.employee_id = e.id)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.public_available_slots(p_slug text, p_service uuid, p_employee uuid, p_date date)
returns table (starts_at timestamptz, employee_ids uuid[])
language plpgsql stable security definer set search_path = '' as $$
declare
  v_t public.tenants;
begin
  v_t := public.bookable_tenant(p_slug);
  if v_t.id is null then return; end if;
  return query
    select s.starts_at, array_agg(s.employee_id order by s.employee_id)
    from public.compute_slots(v_t.id, p_service, p_employee, p_date) s
    group by s.starts_at
    order by s.starts_at;
end;
$$;

create or replace function public.public_book(
  p_slug text, p_service uuid, p_employee uuid, p_starts_at timestamptz,
  p_name text, p_phone text, p_email text default null, p_notes text default null, p_marketing_consent boolean default false
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_t public.tenants;
  v_date date;
  v_customer uuid;
  v_candidate record;
  v_appt uuid;
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
  v_service public.services%rowtype;
  v_employee_name text;
begin
  v_t := public.bookable_tenant(p_slug);
  if v_t.id is null then raise exception 'booking_unavailable' using errcode = 'P0001'; end if;
  if p_name is null or char_length(trim(p_name)) not between 2 and 120 then raise exception 'invalid_name' using errcode = '22023'; end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'invalid_phone' using errcode = '22023'; end if;
  if p_email is not null and (char_length(p_email) > 160 or p_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then raise exception 'invalid_email' using errcode = '22023'; end if;

  -- Anti-abuso (en la base: no se puede saltear llamando a la API directamente)
  if (select count(*) from public.appointments
      where tenant_id = v_t.id and source = 'online' and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'booking_rate_limited' using errcode = 'P0001';
  end if;
  if (select count(*) from public.appointments a join public.customers c on c.id = a.customer_id
      where a.tenant_id = v_t.id and c.phone = p_phone and a.status in ('pending', 'confirmed') and a.starts_at > now())
     >= public.booking_setting(v_t.booking_settings, 'max_active_per_phone') then
    raise exception 'booking_limit_phone' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.appointments a join public.customers c on c.id = a.customer_id
             where a.tenant_id = v_t.id and c.phone = p_phone and a.starts_at = p_starts_at and a.status in ('pending', 'confirmed')) then
    raise exception 'booking_duplicate' using errcode = 'P0001';
  end if;

  select * into v_service from public.services where id = p_service and tenant_id = v_t.id and active;
  if not found then raise exception 'slot_taken' using errcode = 'P0001'; end if;

  -- Cliente: se reutiliza por teléfono. El consentimiento solo se agrega, nunca se quita aquí.
  insert into public.customers (tenant_id, full_name, phone, email, source, marketing_consent, marketing_consent_at, consent_source)
  values (v_t.id, trim(p_name), p_phone, nullif(lower(trim(p_email)), ''), 'online', coalesce(p_marketing_consent, false),
          case when p_marketing_consent then now() end, case when p_marketing_consent then 'booking_form' end)
  on conflict (tenant_id, phone) do update set
    email = coalesce(public.customers.email, excluded.email),
    marketing_consent = public.customers.marketing_consent or excluded.marketing_consent,
    marketing_consent_at = coalesce(public.customers.marketing_consent_at, excluded.marketing_consent_at),
    consent_source = coalesce(public.customers.consent_source, excluded.consent_source)
  returning id into v_customer;

  v_date := (p_starts_at at time zone v_t.timezone)::date;
  -- Se prueba cada barbero libre en ese horario; la restricción EXCLUDE
  -- resuelve la carrera si dos personas reservan a la vez.
  for v_candidate in
    select s.employee_id, s.ends_at from public.compute_slots(v_t.id, p_service, p_employee, v_date) s
    where s.starts_at = p_starts_at
  loop
    begin
      insert into public.appointments (tenant_id, customer_id, employee_id, service_id, starts_at, ends_at, status, source, price,
                                       deposit_amount, notes, public_token_hash, created_by)
      values (v_t.id, v_customer, v_candidate.employee_id, p_service, p_starts_at, v_candidate.ends_at,
              case when public.booking_auto_confirm(v_t.booking_settings) then 'confirmed' else 'pending' end::public.appointment_status,
              'online', coalesce((select custom_price from public.employee_services where employee_id = v_candidate.employee_id and service_id = p_service), v_service.price),
              v_service.deposit_amount, nullif(left(trim(p_notes), 1000), ''), extensions.digest(v_token, 'sha256'), null)
      returning id into v_appt;
      exit;
    exception when exclusion_violation then
      v_appt := null;
    end;
  end loop;

  if v_appt is null then raise exception 'slot_taken' using errcode = 'P0001'; end if;
  select display_name into v_employee_name from public.employees e join public.appointments a on a.employee_id = e.id where a.id = v_appt;

  return jsonb_build_object('appointment_id', v_appt, 'token', v_token, 'starts_at', p_starts_at, 'employee', v_employee_name,
                            'service', v_service.name, 'status', (select status from public.appointments where id = v_appt));
end;
$$;

create or replace function public.appointment_by_token(p_token text)
returns public.appointments language sql stable security definer set search_path = '' as $$
  select * from public.appointments
  where p_token ~ '^[a-f0-9]{48}$' and public_token_hash = extensions.digest(p_token, 'sha256');
$$;

create or replace function public.public_appointment(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_a public.appointments;
  v_t public.tenants;
begin
  v_a := public.appointment_by_token(p_token);
  if v_a.id is null then return null; end if;
  select * into v_t from public.tenants where id = v_a.tenant_id;
  return jsonb_build_object(
    'tenant', jsonb_build_object('name', v_t.name, 'slug', v_t.slug, 'address', v_t.address, 'phone', v_t.phone, 'timezone', v_t.timezone, 'currency', v_t.currency),
    'service_id', v_a.service_id,
    'service', (select name from public.services where id = v_a.service_id),
    'employee_id', v_a.employee_id,
    'employee', (select display_name from public.employees where id = v_a.employee_id),
    'customer', (select split_part(full_name, ' ', 1) from public.customers where id = v_a.customer_id),
    'starts_at', v_a.starts_at,
    'ends_at', v_a.ends_at,
    'status', v_a.status,
    'price', v_a.price,
    'deposit_amount', v_a.deposit_amount,
    'can_change', v_a.status in ('pending', 'confirmed')
                  and v_a.starts_at > now() + make_interval(mins => public.booking_setting(v_t.booking_settings, 'cancel_notice_min'))
  );
end;
$$;

create or replace function public.public_cancel(p_token text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_a public.appointments;
  v_settings jsonb;
begin
  v_a := public.appointment_by_token(p_token);
  if v_a.id is null then raise exception 'appointment_not_found' using errcode = 'P0001'; end if;
  select booking_settings into v_settings from public.tenants where id = v_a.tenant_id;
  if v_a.status not in ('pending', 'confirmed') then raise exception 'appointment_not_changeable' using errcode = 'P0001'; end if;
  if v_a.starts_at <= now() + make_interval(mins => public.booking_setting(v_settings, 'cancel_notice_min')) then
    raise exception 'cancel_too_late' using errcode = 'P0001';
  end if;
  update public.appointments set status = 'cancelled', cancel_reason = coalesce(nullif(left(trim(p_reason), 300), ''), 'Cancelado por el cliente')
  where id = v_a.id;
end;
$$;

create or replace function public.public_reschedule(p_token text, p_starts_at timestamptz)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_a public.appointments;
  v_t public.tenants;
  v_slot record;
begin
  v_a := public.appointment_by_token(p_token);
  if v_a.id is null then raise exception 'appointment_not_found' using errcode = 'P0001'; end if;
  select * into v_t from public.tenants where id = v_a.tenant_id;
  if v_a.status not in ('pending', 'confirmed') then raise exception 'appointment_not_changeable' using errcode = 'P0001'; end if;
  if v_a.starts_at <= now() + make_interval(mins => public.booking_setting(v_t.booking_settings, 'cancel_notice_min')) then
    raise exception 'cancel_too_late' using errcode = 'P0001';
  end if;
  select * into v_slot from public.compute_slots(v_t.id, v_a.service_id, v_a.employee_id, (p_starts_at at time zone v_t.timezone)::date, v_a.id) s
  where s.starts_at = p_starts_at;
  if not found then raise exception 'slot_taken' using errcode = 'P0001'; end if;
  begin
    update public.appointments set starts_at = p_starts_at, ends_at = v_slot.ends_at where id = v_a.id;
  exception when exclusion_violation then
    raise exception 'slot_taken' using errcode = 'P0001';
  end;
  return jsonb_build_object('starts_at', p_starts_at);
end;
$$;

create or replace function public.public_join_waitlist(p_slug text, p_service uuid, p_employee uuid, p_date date, p_name text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_t public.tenants;
begin
  v_t := public.bookable_tenant(p_slug);
  if v_t.id is null then raise exception 'booking_unavailable' using errcode = 'P0001'; end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'invalid_phone' using errcode = '22023'; end if;
  if p_date < (now() at time zone v_t.timezone)::date then raise exception 'invalid_range' using errcode = '22023'; end if;
  if (select count(*) from public.waitlist_entries where tenant_id = v_t.id and phone = p_phone and created_at > now() - interval '1 day') >= 3 then
    raise exception 'booking_rate_limited' using errcode = 'P0001';
  end if;
  insert into public.waitlist_entries (tenant_id, service_id, employee_id, desired_date, full_name, phone)
  values (v_t.id, p_service, p_employee, p_date, trim(p_name), p_phone);
end;
$$;

-- ---------------------------------------------------------------------------
-- CRM: métricas calculadas (vista con security_invoker → respeta RLS)
-- ---------------------------------------------------------------------------
create view public.customer_stats with (security_invoker = true) as
select
  c.id, c.tenant_id, c.full_name, c.phone, c.email, c.created_at, c.archived_at,
  c.marketing_consent, c.preferred_employee_id,
  count(a.id) filter (where a.status = 'completed') as visits,
  min(a.starts_at) filter (where a.status = 'completed') as first_visit,
  max(a.starts_at) filter (where a.status = 'completed') as last_visit,
  min(a.starts_at) filter (where a.status in ('pending', 'confirmed') and a.starts_at > now()) as next_visit,
  count(a.id) filter (where a.status = 'cancelled') as cancellations,
  count(a.id) filter (where a.status = 'no_show') as no_shows,
  coalesce((select sum(p.amount) from public.payments p where p.customer_id = c.id and p.tenant_id = c.tenant_id), 0) as total_spent,
  (select a2.employee_id from public.appointments a2
    where a2.customer_id = c.id and a2.status = 'completed'
    group by a2.employee_id order by count(*) desc, max(a2.starts_at) desc limit 1) as usual_employee_id
from public.customers c
left join public.appointments a on a.customer_id = c.id and a.tenant_id = c.tenant_id
group by c.id;

grant select on public.customer_stats to authenticated;

-- ---------------------------------------------------------------------------
-- Privilegios de funciones
-- ---------------------------------------------------------------------------
revoke execute on function public.compute_slots(uuid, uuid, uuid, date, uuid) from public, anon, authenticated;
revoke execute on function public.bookable_tenant(text) from public, anon, authenticated;
revoke execute on function public.appointment_by_token(text) from public, anon, authenticated;
revoke execute on function public.booking_setting(jsonb, text) from public, anon;
revoke execute on function public.booking_auto_confirm(jsonb) from public, anon;
revoke execute on function public.staff_available_slots(uuid, uuid, uuid, date, uuid) from public, anon;
revoke execute on function public.find_or_create_customer(uuid, text, text, text) from public, anon;
grant execute on function public.booking_setting(jsonb, text), public.booking_auto_confirm(jsonb),
  public.staff_available_slots(uuid, uuid, uuid, date, uuid), public.find_or_create_customer(uuid, text, text, text) to authenticated;

revoke execute on function public.public_booking_page(text), public.public_available_slots(text, uuid, uuid, date),
  public.public_book(text, uuid, uuid, timestamptz, text, text, text, text, boolean), public.public_appointment(text),
  public.public_cancel(text, text), public.public_reschedule(text, timestamptz),
  public.public_join_waitlist(text, uuid, uuid, date, text, text) from public;
grant execute on function public.public_booking_page(text), public.public_available_slots(text, uuid, uuid, date),
  public.public_book(text, uuid, uuid, timestamptz, text, text, text, text, boolean), public.public_appointment(text),
  public.public_cancel(text, text), public.public_reschedule(text, timestamptz),
  public.public_join_waitlist(text, uuid, uuid, date, text, text) to anon, authenticated;
