-- NEXUS REPAIR — instalador completo (generado: concatena supabase/migrations en orden).
-- Pegalo en el SQL Editor de un proyecto de Supabase NUEVO. No lo edites a mano:
-- regeneralo con: npm run sql:bundle

-- ═══ 20261215000001_foundation.sql ═══
-- =============================================================================
-- NEXUS REPAIR 2.0 — 0001 Fundación
-- Perfiles, plataforma (super admin, ajustes, planes), tenants, roles y
-- permisos granulares, membresías, invitaciones, suscripciones y auditoría.
--
-- Modelo de seguridad
--   * Toda fila de negocio lleva tenant_id.
--   * RLS en todas las tablas. Las políticas usan my_tenants('permiso'), que
--     devuelve los tenants donde el usuario autenticado tiene ese permiso
--     (se evalúa una vez por consulta, no por fila).
--   * Escribir requiere además que el tenant tenga acceso 'full' (suscripción
--     o prueba vigente): my_writable_tenants('permiso').
--   * Las funciones SECURITY DEFINER validan permisos explícitamente.
-- =============================================================================

create schema if not exists extensions;

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

/** Token aleatorio de 64 caracteres hex (244 bits de entropía). */
create or replace function public.random_token()
returns text language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

create or replace function public.hash_token(p_token text)
returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- ---------------------------------------------------------------------------
-- Perfiles (1:1 con auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text check (char_length(full_name) <= 120),
  phone       text check (char_length(phone) <= 40),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(left(new.raw_user_meta_data ->> 'full_name', 120), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Plataforma NEXUS: super administradores y ajustes globales
-- (solo se modifican con la clave de servicio / SQL Editor)
-- ---------------------------------------------------------------------------
create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

create table public.platform_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

insert into public.platform_settings (key, value) values
  ('trial_days', '7'),
  ('grace_days', '5'),
  ('trial_plan_code', '"pro"'),
  ('max_tenants_per_user', '5');

create or replace function public.platform_setting(p_key text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select value from public.platform_settings where key = p_key;
$$;

-- ---------------------------------------------------------------------------
-- Planes de suscripción (configurables desde el panel Super Admin)
-- El precio 0 significa "sin precio configurado": no se puede contratar.
-- limits: null en una clave = ilimitado.
-- ---------------------------------------------------------------------------
create table public.subscription_plans (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^[a-z0-9_]{2,30}$'),
  name         text not null check (char_length(name) between 2 and 60),
  description  text check (char_length(description) <= 500),
  price        numeric(12, 2) not null default 0 check (price >= 0),
  currency     text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  billing_interval text not null default 'month' check (billing_interval in ('month')),
  limits       jsonb not null default '{}'::jsonb,
  features     text[] not null default '{}',
  is_active    boolean not null default true,
  is_public    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create trigger subscription_plans_updated_at before update on public.subscription_plans
  for each row execute function public.set_updated_at();

insert into public.subscription_plans (code, name, description, limits, features, sort_order) values
  ('starter', 'Starter', 'Para técnicos independientes.',
   '{"max_users": 2, "max_repairs_month": 150, "storage_mb": 1024, "ai_queries_month": 100, "max_automations": 3}',
   array['repairs', 'customers', 'inventory', 'finance', 'warranties', 'portal'], 1),
  ('pro', 'Pro', 'Para servicios técnicos en crecimiento.',
   '{"max_users": 5, "max_repairs_month": 600, "storage_mb": 5120, "ai_queries_month": 500, "max_automations": 15}',
   array['repairs', 'customers', 'inventory', 'finance', 'warranties', 'portal', 'automations', 'whatsapp', 'ai', 'marketing', 'reports'], 2),
  ('business', 'Business', 'Para empresas con empleados y múltiples operaciones.',
   '{"max_users": 25, "max_repairs_month": null, "storage_mb": 20480, "ai_queries_month": 2000, "max_automations": null}',
   array['repairs', 'customers', 'inventory', 'finance', 'warranties', 'portal', 'automations', 'whatsapp', 'ai', 'marketing', 'reports', 'audit'], 3);

-- ---------------------------------------------------------------------------
-- Tenants (cada negocio)
-- ---------------------------------------------------------------------------
create table public.tenants (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$'),
  legal_name  text check (char_length(legal_name) <= 120),
  tax_id      text check (char_length(tax_id) <= 20),
  phone       text check (char_length(phone) <= 40),
  email       text check (char_length(email) <= 120),
  address     text check (char_length(address) <= 200),
  city        text check (char_length(city) <= 80),
  province    text check (char_length(province) <= 80),
  country     text not null default 'AR' check (country ~ '^[A-Z]{2}$'),
  currency    text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  timezone    text not null default 'America/Argentina/Cordoba' check (char_length(timezone) <= 60),
  order_prefix text not null default 'OT' check (order_prefix ~ '^[A-Z0-9]{1,6}$'),
  receipt_terms text check (char_length(receipt_terms) <= 4000),
  is_demo     boolean not null default false,
  status      text not null default 'active' check (status in ('active', 'suspended')),
  suspended_reason text check (char_length(suspended_reason) <= 500),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger tenants_updated_at before update on public.tenants
  for each row execute function public.set_updated_at();

-- Contadores por tenant (números de orden, ventas, compras…)
create table public.tenant_counters (
  tenant_id  uuid not null references public.tenants (id) on delete cascade,
  key        text not null,
  value      bigint not null default 0,
  primary key (tenant_id, key)
);

create or replace function public.next_counter(p_tenant uuid, p_key text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  insert into public.tenant_counters (tenant_id, key, value) values (p_tenant, p_key, 1)
  on conflict (tenant_id, key) do update set value = public.tenant_counters.value + 1
  returning value into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permisos y roles
-- ---------------------------------------------------------------------------
create table public.permissions (
  key          text primary key check (key ~ '^[a-z_]+:[a-z_]+$'),
  module       text not null,
  description  text not null
);

insert into public.permissions (key, module, description) values
  ('dashboard:read',            'dashboard',   'Ver el panel principal'),
  ('customers:read',            'customers',   'Ver clientes'),
  ('customers:write',           'customers',   'Crear y editar clientes'),
  ('customers:delete',          'customers',   'Eliminar o archivar clientes'),
  ('repairs:read',              'repairs',     'Ver reparaciones'),
  ('repairs:write',             'repairs',     'Crear y gestionar reparaciones, cambiar estados y usar repuestos'),
  ('repairs:delete',            'repairs',     'Eliminar reparaciones (procedimiento controlado)'),
  ('repairs:deliver_with_debt', 'repairs',     'Autorizar la entrega de un equipo con saldo pendiente'),
  ('inventory:read',            'inventory',   'Ver inventario'),
  ('inventory:write',           'inventory',   'Crear y editar productos, proveedores y compras'),
  ('inventory:adjust',          'inventory',   'Ajustar stock manualmente'),
  ('warranties:read',           'warranties',  'Ver garantías'),
  ('warranties:write',          'warranties',  'Gestionar garantías y reclamos'),
  ('finance:read',              'finance',     'Ver finanzas, ganancias y reportes financieros'),
  ('payments:register',         'finance',     'Registrar pagos y ventas'),
  ('payments:void',             'finance',     'Anular pagos'),
  ('expenses:write',            'finance',     'Registrar egresos'),
  ('cash:operate',              'finance',     'Abrir y cerrar caja'),
  ('automations:manage',        'automations', 'Configurar automatizaciones e integraciones'),
  ('messages:send',             'messages',    'Enviar mensajes a clientes'),
  ('marketing:manage',          'marketing',   'Gestionar campañas, cupones y referidos'),
  ('ai:use',                    'ai',          'Usar Nexus AI'),
  ('reports:read',              'reports',     'Ver y exportar reportes'),
  ('audit:read',                'settings',    'Ver la auditoría'),
  ('members:manage',            'settings',    'Gestionar empleados y permisos'),
  ('settings:manage',           'settings',    'Configurar el negocio'),
  ('billing:manage',            'settings',    'Gestionar la suscripción y los pagos a NEXUS');

create table public.roles (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid references public.tenants (id) on delete cascade, -- null = rol del sistema
  key          text not null check (key ~ '^[a-z_]{2,30}$'),
  name         text not null check (char_length(name) between 2 and 40),
  description  text check (char_length(description) <= 300),
  is_system    boolean not null default false,
  rank         integer not null default 0, -- mayor = más privilegios (para impedir escaladas)
  created_at   timestamptz not null default now()
);
create unique index roles_system_key on public.roles (key) where tenant_id is null;
create unique index roles_tenant_key on public.roles (tenant_id, key) where tenant_id is not null;

create table public.role_permissions (
  role_id         uuid not null references public.roles (id) on delete cascade,
  permission_key  text not null references public.permissions (key) on delete cascade,
  primary key (role_id, permission_key)
);

insert into public.roles (key, name, description, is_system, rank) values
  ('owner',        'Propietario',   'Control total del negocio, incluida la suscripción.', true, 100),
  ('admin',        'Administrador', 'Gestiona todo el negocio salvo la suscripción.', true, 80),
  ('accountant',   'Contador',      'Consulta finanzas, reportes y auditoría; registra egresos.', true, 40),
  ('receptionist', 'Recepcionista', 'Registra clientes, órdenes, pagos y opera la caja.', true, 30),
  ('technician',   'Técnico',       'Gestiona reparaciones, diagnósticos y repuestos utilizados.', true, 30);

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r cross join public.permissions p where r.key = 'owner' and r.tenant_id is null;

insert into public.role_permissions (role_id, permission_key)
select r.id, p.key from public.roles r cross join public.permissions p
where r.key = 'admin' and r.tenant_id is null and p.key <> 'billing:manage';

insert into public.role_permissions (role_id, permission_key)
select r.id, k from public.roles r,
  unnest(array['dashboard:read', 'customers:read', 'repairs:read', 'repairs:write', 'inventory:read',
               'warranties:read', 'warranties:write', 'messages:send', 'ai:use']) k
where r.key = 'technician' and r.tenant_id is null;

insert into public.role_permissions (role_id, permission_key)
select r.id, k from public.roles r,
  unnest(array['dashboard:read', 'customers:read', 'customers:write', 'repairs:read', 'repairs:write', 'inventory:read',
               'warranties:read', 'warranties:write', 'payments:register', 'cash:operate', 'messages:send']) k
where r.key = 'receptionist' and r.tenant_id is null;

insert into public.role_permissions (role_id, permission_key)
select r.id, k from public.roles r,
  unnest(array['dashboard:read', 'customers:read', 'repairs:read', 'inventory:read', 'warranties:read',
               'finance:read', 'expenses:write', 'reports:read', 'audit:read', 'ai:use']) k
where r.key = 'accountant' and r.tenant_id is null;

-- ---------------------------------------------------------------------------
-- Miembros del negocio
-- ---------------------------------------------------------------------------
create table public.tenant_members (
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role_id     uuid not null references public.roles (id),
  status      text not null default 'active' check (status in ('active', 'disabled')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (tenant_id, user_id)
);
create index tenant_members_user_idx on public.tenant_members (user_id);
create trigger tenant_members_updated_at before update on public.tenant_members
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Suscripciones (una por tenant). Solo se escriben desde funciones del
-- servidor (alta del tenant, webhooks de pago, Super Admin).
-- access_until: hasta cuándo el negocio tiene acceso completo
--   (fin de la prueba, o fin del período pago + días de gracia).
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null unique references public.tenants (id) on delete cascade,
  plan_id               uuid not null references public.subscription_plans (id),
  status                text not null check (status in ('trialing', 'active', 'past_due', 'expired', 'canceled', 'suspended')),
  trial_ends_at         timestamptz,
  current_period_start  timestamptz,
  current_period_end    timestamptz,
  access_until          timestamptz not null,
  cancel_at_period_end  boolean not null default false,
  provider              text check (provider in ('mercadopago')),
  provider_subscription_id text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index subscriptions_provider_idx on public.subscriptions (provider, provider_subscription_id) where provider_subscription_id is not null;
create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Helpers de autorización (SECURITY DEFINER: evitan recursión de RLS)
-- ---------------------------------------------------------------------------

/** 'full' = puede operar; 'read_only' = prueba o suscripción vencida, o negocio suspendido. */
create or replace function public.tenant_access(p_tenant uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when t.status = 'suspended' then 'read_only'
    when s.status = 'suspended' then 'read_only'
    when s.access_until > now() then 'full'
    else 'read_only'
  end
  from public.tenants t
  left join public.subscriptions s on s.tenant_id = t.id
  where t.id = p_tenant;
$$;

/** Tenants donde el usuario actual tiene el permiso (miembro activo). */
create or replace function public.my_tenants(p_permission text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.tenant_id
  from public.tenant_members m
  join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = p_permission
  where m.user_id = auth.uid() and m.status = 'active';
$$;

/** Igual que my_tenants, pero solo si el tenant tiene acceso completo (puede escribir). */
create or replace function public.my_writable_tenants(p_permission text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select t from public.my_tenants(p_permission) t where public.tenant_access(t) = 'full';
$$;

/** Tenants de los que el usuario es miembro activo. */
create or replace function public.my_member_tenants()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select tenant_id from public.tenant_members where user_id = auth.uid() and status = 'active';
$$;

create or replace function public.has_permission(p_tenant uuid, p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.my_tenants(p_permission) t where t = p_tenant);
$$;

/** Para funciones transaccionales: valida permiso y estado de la suscripción. */
create or replace function public.assert_can(p_tenant uuid, p_permission text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.has_permission(p_tenant, p_permission) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.tenant_access(p_tenant) <> 'full' then
    raise exception 'subscription_inactive' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.member_rank(p_tenant uuid, p_user uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select r.rank from public.tenant_members m join public.roles r on r.id = m.role_id
  where m.tenant_id = p_tenant and m.user_id = p_user and m.status = 'active'
    and p_tenant in (select public.my_member_tenants());
$$;

/** ¿Comparte el usuario actual algún negocio con p_user? (para ver nombres del equipo) */
create or replace function public.shares_tenant_with(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members a
    join public.tenant_members b on b.tenant_id = a.tenant_id
    where a.user_id = auth.uid() and b.user_id = p_user
  );
$$;

-- ---------------------------------------------------------------------------
-- Reglas de integridad del equipo
--   * Siempre queda al menos un Propietario activo.
--   * Nadie asigna ni modifica a alguien con un rol de rango mayor al propio.
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER a propósito: current_user distingue un cambio hecho por un
-- usuario (rol authenticated, vía API) de uno hecho por funciones del sistema
-- (create_tenant, accept_invitation) que corren como dueño.
create or replace function public.guard_tenant_members()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_owner_role uuid := (select id from public.roles where key = 'owner' and tenant_id is null);
  v_tenant uuid := coalesce(new.tenant_id, old.tenant_id);
  v_actor_rank integer;
  v_target_rank integer;
begin
  -- Rol válido para este tenant (del sistema o propio del tenant)
  if tg_op in ('INSERT', 'UPDATE') and not exists (
    select 1 from public.roles r where r.id = new.role_id and (r.tenant_id is null or r.tenant_id = new.tenant_id)
  ) then
    raise exception 'invalid_role';
  end if;

  if tg_op = 'UPDATE' and (new.tenant_id <> old.tenant_id or new.user_id <> old.user_id) then
    raise exception 'member_immutable';
  end if;

  -- Controles de rango cuando lo hace un usuario (no el sistema / clave de servicio)
  if current_user = 'authenticated' then
    v_actor_rank := coalesce(public.member_rank(v_tenant, auth.uid()), 0);
    if tg_op in ('UPDATE', 'DELETE') and old.user_id <> auth.uid() then
      v_target_rank := (select rank from public.roles where id = old.role_id);
      if v_target_rank > v_actor_rank then raise exception 'forbidden_rank'; end if;
    end if;
    if tg_op in ('INSERT', 'UPDATE') then
      if (select rank from public.roles where id = new.role_id) > v_actor_rank then
        raise exception 'forbidden_rank';
      end if;
    end if;
  end if;

  -- Siempre al menos un propietario activo
  if tg_op in ('UPDATE', 'DELETE') and old.role_id = v_owner_role and old.status = 'active'
     and (tg_op = 'DELETE' or new.role_id <> v_owner_role or new.status <> 'active') then
    if not exists (
      select 1 from public.tenant_members m
      where m.tenant_id = old.tenant_id and m.user_id <> old.user_id and m.role_id = v_owner_role and m.status = 'active'
    ) and exists (select 1 from public.tenants where id = old.tenant_id) then
      raise exception 'last_owner';
    end if;
  end if;

  return coalesce(new, old);
end;
$$;

create trigger tenant_members_guard
  before insert or update or delete on public.tenant_members
  for each row execute function public.guard_tenant_members();

-- ---------------------------------------------------------------------------
-- Alta de un negocio: tenant + propietario + suscripción de prueba
-- Los datos por defecto de cada módulo (categorías, métodos de pago,
-- garantías…) se crean con triggers AFTER INSERT en las migraciones siguientes.
-- ---------------------------------------------------------------------------
create or replace function public.create_tenant(
  p_name text, p_slug text, p_phone text default null, p_city text default null, p_province text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_tenant uuid;
  v_plan uuid;
  v_trial_days integer := coalesce((public.platform_setting('trial_days'))::text::integer, 7);
  v_max integer := coalesce((public.platform_setting('max_tenants_per_user'))::text::integer, 5);
begin
  if v_user is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if (select count(*) from public.tenants where created_by = v_user) >= v_max then
    raise exception 'tenant_limit';
  end if;

  insert into public.tenants (name, slug, phone, city, province, created_by)
  values (trim(p_name), lower(trim(p_slug)), nullif(trim(p_phone), ''), nullif(trim(p_city), ''), nullif(trim(p_province), ''), v_user)
  returning id into v_tenant;

  insert into public.tenant_members (tenant_id, user_id, role_id)
  values (v_tenant, v_user, (select id from public.roles where key = 'owner' and tenant_id is null));

  select id into v_plan from public.subscription_plans
  where code = coalesce(public.platform_setting('trial_plan_code') #>> '{}', 'pro');
  if v_plan is null then
    select id into v_plan from public.subscription_plans where is_active order by sort_order limit 1;
  end if;

  insert into public.subscriptions (tenant_id, plan_id, status, trial_ends_at, access_until)
  values (v_tenant, v_plan, 'trialing', now() + make_interval(days => v_trial_days), now() + make_interval(days => v_trial_days));

  return v_tenant;
end;
$$;

-- ---------------------------------------------------------------------------
-- Invitaciones (el token se entrega una sola vez; se guarda su hash)
-- ---------------------------------------------------------------------------
create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  email       text not null check (char_length(email) between 3 and 120),
  role_id     uuid not null references public.roles (id),
  token_hash  text not null unique,
  invited_by  uuid references auth.users (id) on delete set null,
  expires_at  timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index invitations_pending_email on public.invitations (tenant_id, lower(email)) where accepted_at is null;

create or replace function public.create_invitation(p_tenant uuid, p_email text, p_role uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := public.random_token();
  v_limit integer;
begin
  perform public.assert_can(p_tenant, 'members:manage');
  if not exists (select 1 from public.roles r where r.id = p_role and (r.tenant_id is null or r.tenant_id = p_tenant)) then
    raise exception 'invalid_role';
  end if;
  if (select rank from public.roles where id = p_role) > coalesce(public.member_rank(p_tenant, auth.uid()), 0) then
    raise exception 'forbidden_rank';
  end if;
  -- Límite de usuarios del plan (miembros activos + invitaciones pendientes)
  select (p.limits ->> 'max_users')::integer into v_limit
  from public.subscriptions s join public.subscription_plans p on p.id = s.plan_id where s.tenant_id = p_tenant;
  if v_limit is not null and (
    (select count(*) from public.tenant_members where tenant_id = p_tenant and status = 'active')
    + (select count(*) from public.invitations where tenant_id = p_tenant and accepted_at is null and expires_at > now())
  ) >= v_limit then
    raise exception 'plan_limit_users';
  end if;
  -- Reemplaza una invitación pendiente previa al mismo correo
  delete from public.invitations where tenant_id = p_tenant and lower(email) = lower(trim(p_email)) and accepted_at is null;
  insert into public.invitations (tenant_id, email, role_id, token_hash, invited_by)
  values (p_tenant, lower(trim(p_email)), p_role, public.hash_token(v_token), auth.uid());
  return v_token;
end;
$$;

create or replace function public.get_invitation(p_token text)
returns table (tenant_name text, role_name text, email text, expires_at timestamptz, accepted boolean)
language sql stable security definer set search_path = '' as $$
  select t.name, r.name, i.email, i.expires_at, i.accepted_at is not null
  from public.invitations i
  join public.tenants t on t.id = i.tenant_id
  join public.roles r on r.id = i.role_id
  where i.token_hash = public.hash_token(p_token)
    and lower(i.email) = lower((select email from auth.users where id = auth.uid()));
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.invitations%rowtype;
  v_email text := (select email from auth.users where id = auth.uid());
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_inv from public.invitations
  where token_hash = public.hash_token(p_token) and accepted_at is null and expires_at > now()
  for update;
  if not found then raise exception 'invitation_invalid'; end if;
  if lower(v_inv.email) <> lower(coalesce(v_email, '')) then raise exception 'invitation_email_mismatch'; end if;

  insert into public.tenant_members (tenant_id, user_id, role_id)
  values (v_inv.tenant_id, auth.uid(), v_inv.role_id)
  on conflict (tenant_id, user_id) do update set role_id = excluded.role_id, status = 'active';

  update public.invitations set accepted_at = now(), accepted_by = auth.uid() where id = v_inv.id;
  return v_inv.tenant_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auditoría (inmutable; la escriben triggers y funciones del servidor)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  tenant_id   uuid references public.tenants (id) on delete cascade,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null check (char_length(action) <= 60),
  entity      text not null check (char_length(entity) <= 60),
  entity_id   text check (char_length(entity_id) <= 80),
  old_data    jsonb,
  new_data    jsonb,
  metadata    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_tenant_idx on public.audit_logs (tenant_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (tenant_id, entity, entity_id);

/** Trigger genérico: guarda alta, cambios (solo columnas modificadas) y bajas. */
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_tenant uuid;
  v_id text;
  v_changed_old jsonb := '{}'::jsonb;
  v_changed_new jsonb := '{}'::jsonb;
  k text;
begin
  v_tenant := coalesce((v_new ->> 'tenant_id'), (v_old ->> 'tenant_id'),
                       case when tg_table_name = 'tenants' then coalesce(v_new ->> 'id', v_old ->> 'id') end)::uuid;
  v_id := coalesce(v_new ->> 'id', v_old ->> 'id', v_new ->> 'user_id', v_old ->> 'user_id');

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(v_new) loop
      if k not in ('updated_at') and (v_new -> k) is distinct from (v_old -> k) then
        v_changed_old := v_changed_old || jsonb_build_object(k, v_old -> k);
        v_changed_new := v_changed_new || jsonb_build_object(k, v_new -> k);
      end if;
    end loop;
    if v_changed_new = '{}'::jsonb then return new; end if;
    v_old := v_changed_old;
    v_new := v_changed_new;
  end if;

  -- Si se está borrando el tenant completo, no se audita cada fila en cascada.
  if tg_op = 'DELETE' and tg_table_name <> 'tenants' and not exists (select 1 from public.tenants where id = v_tenant) then
    return old;
  end if;

  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, old_data, new_data)
  values (case when tg_op = 'DELETE' and tg_table_name = 'tenants' then null else v_tenant end,
          auth.uid(), lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end;
$$;

/** Evento de aplicación (exportaciones, accesos de soporte, envíos…). */
create or replace function public.log_event(p_tenant uuid, p_action text, p_entity text, p_entity_id text default null, p_metadata jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.my_member_tenants() t where t = p_tenant) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, metadata)
  values (p_tenant, auth.uid(), left(p_action, 60), left(p_entity, 60), left(p_entity_id, 80), p_metadata);
end;
$$;

create trigger tenants_audit after insert or update or delete on public.tenants
  for each row execute function public.audit_row();
create trigger tenant_members_audit after insert or update or delete on public.tenant_members
  for each row execute function public.audit_row();
create trigger subscriptions_audit after insert or update on public.subscriptions
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.platform_admins enable row level security;
alter table public.platform_settings enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.tenants enable row level security;
alter table public.tenant_counters enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.tenant_members enable row level security;
alter table public.subscriptions enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_logs enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_tenant_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy platform_admins_self on public.platform_admins for select to authenticated
  using (user_id = auth.uid());

create policy plans_select on public.subscription_plans for select to anon, authenticated
  using (is_active and is_public);

create policy tenants_select on public.tenants for select to authenticated
  using (id in (select public.my_member_tenants()));
create policy tenants_update on public.tenants for update to authenticated
  using (id in (select public.my_writable_tenants('settings:manage')))
  with check (id in (select public.my_writable_tenants('settings:manage')));
create policy tenants_delete on public.tenants for delete to authenticated
  using (id in (select public.my_tenants('billing:manage')));

create policy permissions_select on public.permissions for select to authenticated using (true);
create policy roles_select on public.roles for select to authenticated
  using (tenant_id is null or tenant_id in (select public.my_member_tenants()));
create policy role_permissions_select on public.role_permissions for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and (r.tenant_id is null or r.tenant_id in (select public.my_member_tenants()))));

create policy members_select on public.tenant_members for select to authenticated
  using (tenant_id in (select public.my_member_tenants()));
create policy members_update on public.tenant_members for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('members:manage')))
  with check (tenant_id in (select public.my_writable_tenants('members:manage')));
-- Quitar miembros (gestión del equipo) o salir uno mismo del negocio
create policy members_delete on public.tenant_members for delete to authenticated
  using (tenant_id in (select public.my_tenants('members:manage')) or user_id = auth.uid());

create policy subscriptions_select on public.subscriptions for select to authenticated
  using (tenant_id in (select public.my_member_tenants()));

create policy invitations_select on public.invitations for select to authenticated
  using (tenant_id in (select public.my_tenants('members:manage')));
create policy invitations_delete on public.invitations for delete to authenticated
  using (tenant_id in (select public.my_tenants('members:manage')));

create policy audit_select on public.audit_logs for select to authenticated
  using (tenant_id in (select public.my_tenants('audit:read')));

-- ---------------------------------------------------------------------------
-- Privilegios (la RLS se aplica encima). Supabase otorga todo por defecto:
-- se revoca y se concede solo lo necesario, columna por columna cuando hace falta.
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

revoke all on table public.profiles, public.platform_admins, public.platform_settings, public.subscription_plans,
  public.tenants, public.tenant_counters, public.permissions, public.roles, public.role_permissions,
  public.tenant_members, public.subscriptions, public.invitations, public.audit_logs
from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name, phone) on public.profiles to authenticated;
grant select on public.platform_admins to authenticated;
grant select on public.subscription_plans to anon, authenticated;
grant select, delete on public.tenants to authenticated;
grant update (name, legal_name, tax_id, phone, email, address, city, province, currency, timezone, order_prefix, receipt_terms)
  on public.tenants to authenticated;
grant select on public.permissions, public.roles, public.role_permissions to authenticated;
grant select, delete on public.tenant_members to authenticated;
grant update (role_id, status) on public.tenant_members to authenticated;
grant select on public.subscriptions to authenticated;
grant select, delete on public.invitations to authenticated;
grant select on public.audit_logs to authenticated;

revoke all on function
  public.set_updated_at(), public.random_token(), public.hash_token(text), public.handle_new_user(),
  public.is_platform_admin(), public.platform_setting(text), public.next_counter(uuid, text),
  public.tenant_access(uuid), public.my_tenants(text), public.my_writable_tenants(text), public.my_member_tenants(),
  public.has_permission(uuid, text), public.assert_can(uuid, text), public.member_rank(uuid, uuid),
  public.shares_tenant_with(uuid), public.guard_tenant_members(),
  public.create_tenant(text, text, text, text, text), public.create_invitation(uuid, text, uuid),
  public.get_invitation(text), public.accept_invitation(text), public.audit_row(),
  public.log_event(uuid, text, text, text, jsonb)
from public, anon, authenticated;

grant execute on function
  public.is_platform_admin(), public.tenant_access(uuid), public.my_tenants(text), public.my_writable_tenants(text),
  public.my_member_tenants(), public.member_rank(uuid, uuid), public.has_permission(uuid, text), public.shares_tenant_with(uuid),
  public.create_tenant(text, text, text, text, text), public.create_invitation(uuid, text, uuid),
  public.get_invitation(text), public.accept_invitation(text), public.log_event(uuid, text, text, text, jsonb)
to authenticated;

-- ═══ 20261215000002_operations.sql ═══
-- =============================================================================
-- NEXUS REPAIR 2.0 — 0002 Operación
-- Clientes (CRM), dispositivos, órdenes de reparación, historial de estados,
-- fotos, repuestos usados, inventario (categorías, proveedores, productos,
-- movimientos, compras) y garantías.
--
-- Reglas
--   * products.stock / avg_cost y los importes derivados de una orden NO se
--     pueden actualizar directamente: solo cambian a través de las funciones
--     transaccionales de este archivo, que bloquean la fila y registran el
--     movimiento (stock_movements es inmutable).
--   * El estado de una orden solo cambia con change_repair_status() /
--     cancel_repair_order(), que dejan historial.
--   * No existe ningún campo para contraseñas o patrones de desbloqueo.
-- =============================================================================

create extension if not exists pg_trgm with schema extensions;
-- Supabase ya lo concede; se repite para que la migración sea portable.
grant usage on schema extensions to authenticated;

-- ---------------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------------
/**
 * Teléfono normalizado (formato nacional argentino de 10 dígitos: área + número)
 * para búsquedas y detección de duplicados. Quita el prefijo internacional
 * (00/54), el 9 de celulares, el 0 de larga distancia y el 15 que sigue al
 * código de área: "0351 15 555-1234" y "+54 9 351 555-1234" → "3515551234".
 * Mantener en sincronía con normalizePhone() en src/lib/phone.ts.
 */
create or replace function public.normalize_phone(p_phone text)
returns text language plpgsql immutable set search_path = '' as $$
declare d text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if d like '00%' then d := substr(d, 3); end if;
  if length(d) > 10 and d like '54%' then
    d := substr(d, 3);
    if length(d) > 10 and d like '9%' then d := substr(d, 2); end if;
  end if;
  if d like '0%' then d := substr(d, 2); end if;
  if length(d) = 12 then
    if substr(d, 3, 2) = '15' then d := substr(d, 1, 2) || substr(d, 5);
    elsif substr(d, 4, 2) = '15' then d := substr(d, 1, 3) || substr(d, 6);
    elsif substr(d, 5, 2) = '15' then d := substr(d, 1, 4) || substr(d, 7);
    end if;
  end if;
  return nullif(right(d, 10), '');
end;
$$;

/** Texto sin acentos y en minúsculas para búsquedas. */
create or replace function public.search_text(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
$$;

-- ---------------------------------------------------------------------------
-- Clientes
-- ---------------------------------------------------------------------------
create table public.customers (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references public.tenants (id) on delete cascade,
  full_name            text not null check (char_length(full_name) between 2 and 120),
  phone                text check (char_length(phone) <= 40),
  phone_normalized     text generated always as (public.normalize_phone(phone)) stored,
  email                text check (char_length(email) <= 120),
  document_id          text check (char_length(document_id) <= 20),
  notes                text check (char_length(notes) <= 2000),
  tags                 text[] not null default '{}',
  segment              text not null default 'regular' check (segment in ('regular', 'frequent', 'vip', 'business', 'problematic')),
  contact_preference   text not null default 'whatsapp' check (contact_preference in ('whatsapp', 'phone', 'email', 'none')),
  marketing_consent    boolean not null default false,
  marketing_consent_at timestamptz,
  referred_by          uuid references public.customers (id) on delete set null,
  search               text generated always as (public.search_text(full_name || ' ' || coalesce(phone, '') || ' ' || coalesce(email, ''))) stored,
  archived_at          timestamptz,
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint customers_not_self_referred check (referred_by is null or referred_by <> id)
);
create index customers_tenant_idx on public.customers (tenant_id, created_at desc);
create index customers_phone_idx on public.customers (tenant_id, phone_normalized);
create index customers_search_idx on public.customers using gin (search extensions.gin_trgm_ops);
create trigger customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();

create or replace function public.customers_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, auth.uid());
  elsif new.tenant_id <> old.tenant_id then
    raise exception 'tenant_immutable';
  end if;
  if new.marketing_consent and (tg_op = 'INSERT' or not old.marketing_consent) then
    new.marketing_consent_at := now();
  elsif not new.marketing_consent then
    new.marketing_consent_at := null;
  end if;
  if new.referred_by is not null and not exists (select 1 from public.customers c where c.id = new.referred_by and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  return new;
end;
$$;
create trigger customers_before_write before insert or update on public.customers
  for each row execute function public.customers_before_write();

/**
 * Posibles duplicados: mismo teléfono, mismo correo o nombre muy parecido.
 * Corre con los permisos del usuario (RLS), así que solo ve su negocio.
 */
create or replace function public.find_customer_duplicates(p_tenant uuid, p_name text, p_phone text, p_email text default null, p_exclude uuid default null)
returns table (id uuid, full_name text, phone text, email text, reason text, score real)
language sql stable set search_path = '' as $$
  select c.id, c.full_name, c.phone, c.email,
    case
      when public.normalize_phone(p_phone) is not null and c.phone_normalized = public.normalize_phone(p_phone) then 'phone'
      when nullif(trim(p_email), '') is not null and lower(c.email) = lower(trim(p_email)) then 'email'
      else 'name'
    end,
    extensions.similarity(public.search_text(c.full_name), public.search_text(p_name))
  from public.customers c
  where c.tenant_id = p_tenant and c.archived_at is null and (p_exclude is null or c.id <> p_exclude)
    and (
      (public.normalize_phone(p_phone) is not null and c.phone_normalized = public.normalize_phone(p_phone))
      or (nullif(trim(p_email), '') is not null and lower(c.email) = lower(trim(p_email)))
      or extensions.similarity(public.search_text(c.full_name), public.search_text(p_name)) >= 0.55
    )
  order by 6 desc
  limit 5;
$$;

-- ---------------------------------------------------------------------------
-- Dispositivos
-- El IMEI y el número de serie son datos sensibles y opcionales.
-- ---------------------------------------------------------------------------
create table public.devices (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants (id) on delete cascade,
  customer_id    uuid not null references public.customers (id) on delete cascade,
  brand          text not null check (char_length(brand) between 1 and 60),
  model          text not null check (char_length(model) between 1 and 80),
  color          text check (char_length(color) <= 40),
  imei           text check (imei ~ '^[0-9]{14,16}$'),
  serial_number  text check (char_length(serial_number) <= 60),
  notes          text check (char_length(notes) <= 1000),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index devices_customer_idx on public.devices (tenant_id, customer_id);
create index devices_imei_idx on public.devices (tenant_id, imei) where imei is not null;
create trigger devices_updated_at before update on public.devices
  for each row execute function public.set_updated_at();

/** Garantiza que las referencias apunten a filas del mismo tenant. */
create or replace function public.devices_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
  if not exists (select 1 from public.customers c where c.id = new.customer_id and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  return new;
end;
$$;
create trigger devices_before_write before insert or update on public.devices
  for each row execute function public.devices_before_write();

-- ---------------------------------------------------------------------------
-- Inventario: categorías, proveedores, productos y movimientos
-- ---------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 60),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (tenant_id, name)
);

create table public.suppliers (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 120),
  contact_name text check (char_length(contact_name) <= 120),
  phone       text check (char_length(phone) <= 40),
  email       text check (char_length(email) <= 120),
  notes       text check (char_length(notes) <= 1000),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, name)
);
create trigger suppliers_updated_at before update on public.suppliers
  for each row execute function public.set_updated_at();

create table public.products (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  sku                text check (char_length(sku) between 1 and 40),
  name               text not null check (char_length(name) between 2 and 160),
  category_id        uuid references public.categories (id) on delete set null,
  compatible_brand   text check (char_length(compatible_brand) <= 60),
  compatible_model   text check (char_length(compatible_model) <= 120),
  supplier_id        uuid references public.suppliers (id) on delete set null,
  purchase_price     numeric(12, 2) not null default 0 check (purchase_price >= 0), -- último precio de compra
  avg_cost           numeric(12, 2) not null default 0 check (avg_cost >= 0),       -- costo promedio ponderado
  sale_price         numeric(12, 2) not null default 0 check (sale_price >= 0),
  stock              numeric(12, 2) not null default 0 check (stock >= 0),
  min_stock          numeric(12, 2) not null default 0 check (min_stock >= 0),
  location           text check (char_length(location) <= 60),
  is_active          boolean not null default true,
  search             text generated always as (public.search_text(name || ' ' || coalesce(sku, '') || ' ' || coalesce(compatible_brand, '') || ' ' || coalesce(compatible_model, ''))) stored,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index products_sku_idx on public.products (tenant_id, lower(sku)) where sku is not null;
create index products_tenant_idx on public.products (tenant_id, name);
create index products_search_idx on public.products using gin (search extensions.gin_trgm_ops);
create index products_low_stock_idx on public.products (tenant_id) where is_active and stock <= min_stock;
create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

create or replace function public.products_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
  if new.category_id is not null and not exists (select 1 from public.categories c where c.id = new.category_id and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if tg_op = 'INSERT' then
    -- El costo promedio inicial es el precio de compra informado.
    new.avg_cost := new.purchase_price;
  end if;
  return new;
end;
$$;
create trigger products_before_write before insert or update on public.products
  for each row execute function public.products_before_write();

create table public.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants (id) on delete cascade,
  product_id      uuid not null references public.products (id) on delete cascade,
  kind            text not null check (kind in ('initial', 'purchase', 'sale', 'sale_return', 'repair_use', 'repair_return', 'adjustment')),
  quantity        numeric(12, 2) not null check (quantity <> 0), -- positivo entra, negativo sale
  unit_cost       numeric(12, 2) not null default 0,
  balance_after   numeric(12, 2) not null,
  reference_type  text check (reference_type in ('repair_part', 'purchase', 'sale')),
  reference_id    uuid,
  note            text check (char_length(note) <= 300),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index stock_movements_product_idx on public.stock_movements (tenant_id, product_id, created_at desc);

/**
 * Núcleo de stock (uso interno). Bloquea el producto, valida que no quede
 * negativo, actualiza el costo promedio en entradas con costo, y registra
 * el movimiento. Devuelve el id del movimiento.
 */
create or replace function public.apply_stock_movement(
  p_product uuid, p_kind text, p_quantity numeric, p_unit_cost numeric, p_ref_type text, p_ref_id uuid, p_note text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products%rowtype;
  v_new numeric;
  v_cost numeric;
  v_id uuid;
begin
  select * into v_p from public.products where id = p_product for update;
  if not found then raise exception 'not_found'; end if;
  v_new := v_p.stock + p_quantity;
  if v_new < 0 then raise exception 'insufficient_stock'; end if;
  v_cost := coalesce(p_unit_cost, v_p.avg_cost);

  if p_quantity > 0 and p_kind in ('purchase', 'adjustment', 'initial') and p_unit_cost is not null then
    update public.products set
      avg_cost = round(((greatest(v_p.stock, 0) * v_p.avg_cost) + (p_quantity * p_unit_cost)) / nullif(greatest(v_p.stock, 0) + p_quantity, 0), 2),
      purchase_price = case when p_kind = 'purchase' then p_unit_cost else purchase_price end,
      stock = v_new
    where id = p_product;
  else
    update public.products set stock = v_new where id = p_product;
  end if;

  insert into public.stock_movements (tenant_id, product_id, kind, quantity, unit_cost, balance_after, reference_type, reference_id, note, created_by)
  values (v_p.tenant_id, p_product, p_kind, p_quantity, v_cost, v_new, p_ref_type, p_ref_id, left(p_note, 300), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

/** Stock inicial al crear un producto: queda como movimiento 'initial'. */
create or replace function public.products_initial_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.stock > 0 then
    insert into public.stock_movements (tenant_id, product_id, kind, quantity, unit_cost, balance_after, note, created_by)
    values (new.tenant_id, new.id, 'initial', new.stock, new.avg_cost, new.stock, 'Stock inicial', auth.uid());
  end if;
  return new;
end;
$$;
create trigger products_initial_stock after insert on public.products
  for each row execute function public.products_initial_stock();

/** Ajuste manual de stock (conteo físico, rotura, pérdida…). */
create or replace function public.adjust_stock(p_product uuid, p_quantity numeric, p_note text, p_unit_cost numeric default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.products where id = p_product;
  if v_tenant is null then raise exception 'not_found'; end if;
  perform public.assert_can(v_tenant, 'inventory:adjust');
  if p_quantity = 0 then raise exception 'invalid_quantity'; end if;
  if char_length(trim(coalesce(p_note, ''))) < 3 then raise exception 'reason_required'; end if;
  return public.apply_stock_movement(p_product, 'adjustment', p_quantity, p_unit_cost, null, null, p_note);
end;
$$;

-- Compras a proveedores (la función que las registra está en 0003, porque
-- genera el egreso correspondiente).
create table public.purchases (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  number        text not null,
  supplier_id   uuid references public.suppliers (id) on delete set null,
  purchased_at  date not null default current_date,
  invoice_ref   text check (char_length(invoice_ref) <= 60),
  total         numeric(12, 2) not null default 0 check (total >= 0),
  notes         text check (char_length(notes) <= 1000),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (tenant_id, number)
);
create index purchases_tenant_idx on public.purchases (tenant_id, purchased_at desc);

create table public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  purchase_id  uuid not null references public.purchases (id) on delete cascade,
  product_id   uuid not null references public.products (id) on delete restrict,
  quantity     numeric(12, 2) not null check (quantity > 0),
  unit_cost    numeric(12, 2) not null check (unit_cost >= 0)
);
create index purchase_items_purchase_idx on public.purchase_items (purchase_id);
create index purchase_items_product_idx on public.purchase_items (tenant_id, product_id);

-- ---------------------------------------------------------------------------
-- Garantías: políticas por negocio y tipo de servicio
-- ---------------------------------------------------------------------------
create table public.warranty_policies (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants (id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 80),
  service_type  text check (char_length(service_type) <= 80),
  days          integer not null check (days between 0 and 1095),
  conditions    text check (char_length(conditions) <= 4000),
  is_default    boolean not null default false,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, name)
);
create unique index warranty_policies_default on public.warranty_policies (tenant_id) where is_default;
create trigger warranty_policies_updated_at before update on public.warranty_policies
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Órdenes de reparación
-- ---------------------------------------------------------------------------
create table public.repair_orders (
  id                     uuid primary key default gen_random_uuid(),
  tenant_id              uuid not null references public.tenants (id) on delete cascade,
  seq                    bigint not null,
  order_number           text not null,
  customer_id            uuid not null references public.customers (id) on delete restrict,
  device_id              uuid not null references public.devices (id) on delete restrict,
  contact_phone          text check (char_length(contact_phone) <= 40),
  status                 text not null default 'received' check (status in (
                           'received', 'diagnosing', 'quote_sent', 'awaiting_approval', 'awaiting_parts',
                           'repairing', 'testing', 'ready', 'delivered', 'canceled')),
  intake_condition       text check (char_length(intake_condition) <= 2000),
  accessories            text check (char_length(accessories) <= 300),
  reported_issue         text not null check (char_length(reported_issue) between 2 and 2000),
  diagnosis              text check (char_length(diagnosis) <= 4000),
  work_performed         text check (char_length(work_performed) <= 4000),
  service_type           text check (char_length(service_type) <= 80),
  labor_cost             numeric(12, 2) not null default 0 check (labor_cost >= 0),
  parts_cost             numeric(12, 2) not null default 0 check (parts_cost >= 0), -- derivado de repair_parts
  quoted_price           numeric(12, 2) check (quoted_price >= 0),
  final_price            numeric(12, 2) check (final_price >= 0),
  amount_paid            numeric(12, 2) not null default 0 check (amount_paid >= 0), -- derivado de payments (0003)
  technician_id          uuid references auth.users (id) on delete set null,
  received_at            timestamptz not null default now(),
  estimated_delivery_at  timestamptz,
  delivered_at           timestamptz,
  quote_approved_at      timestamptz,
  customer_accepted_at   timestamptz, -- aceptación de condiciones en la recepción
  delivered_with_debt_by uuid references auth.users (id) on delete set null,
  canceled_reason        text check (char_length(canceled_reason) <= 500),
  warranty_policy_id     uuid references public.warranty_policies (id) on delete set null,
  warranty_days          integer not null default 0 check (warranty_days between 0 and 1095),
  notes                  text check (char_length(notes) <= 4000),
  created_by             uuid references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (tenant_id, seq),
  unique (tenant_id, order_number)
);
create index repair_orders_tenant_status_idx on public.repair_orders (tenant_id, status, received_at desc);
create index repair_orders_customer_idx on public.repair_orders (tenant_id, customer_id, received_at desc);
create index repair_orders_received_idx on public.repair_orders (tenant_id, received_at desc);
create index repair_orders_delivered_idx on public.repair_orders (tenant_id, delivered_at) where delivered_at is not null;
create index repair_orders_technician_idx on public.repair_orders (tenant_id, technician_id) where technician_id is not null;
create trigger repair_orders_updated_at before update on public.repair_orders
  for each row execute function public.set_updated_at();

/** Importe que se le cobra al cliente: final si existe, si no, el presupuesto. */
create or replace function public.repair_total(o public.repair_orders)
returns numeric language sql immutable set search_path = '' as $$
  select coalesce(o.final_price, o.quoted_price, 0);
$$;

create or replace function public.repair_orders_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id or new.seq <> old.seq or new.order_number <> old.order_number then
      raise exception 'tenant_immutable';
    end if;
    -- Una orden cerrada solo admite cambios en las observaciones.
    if old.status in ('delivered', 'canceled') and current_user = 'authenticated' and (
      new.final_price is distinct from old.final_price or new.quoted_price is distinct from old.quoted_price
      or new.labor_cost is distinct from old.labor_cost or new.customer_id is distinct from old.customer_id
      or new.device_id is distinct from old.device_id or new.diagnosis is distinct from old.diagnosis
      or new.work_performed is distinct from old.work_performed or new.warranty_days is distinct from old.warranty_days
    ) then
      raise exception 'repair_locked';
    end if;
  end if;
  if not exists (select 1 from public.customers c where c.id = new.customer_id and c.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if not exists (select 1 from public.devices d where d.id = new.device_id and d.tenant_id = new.tenant_id and d.customer_id = new.customer_id) then
    raise exception 'invalid_reference';
  end if;
  if new.technician_id is not null and not exists (
    select 1 from public.tenant_members m where m.tenant_id = new.tenant_id and m.user_id = new.technician_id
  ) then
    raise exception 'invalid_reference';
  end if;
  if new.warranty_policy_id is not null and not exists (
    select 1 from public.warranty_policies w where w.id = new.warranty_policy_id and w.tenant_id = new.tenant_id
  ) then
    raise exception 'invalid_reference';
  end if;
  return new;
end;
$$;
create trigger repair_orders_before_write before insert or update on public.repair_orders
  for each row execute function public.repair_orders_before_write();

create table public.repair_status_history (
  id               bigint generated always as identity primary key,
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  repair_order_id  uuid not null references public.repair_orders (id) on delete cascade,
  from_status      text,
  to_status        text not null,
  note             text check (char_length(note) <= 500),
  changed_by       uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index repair_status_history_order_idx on public.repair_status_history (repair_order_id, created_at);
create index repair_status_history_tenant_idx on public.repair_status_history (tenant_id, created_at desc);

create table public.repair_photos (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  repair_order_id  uuid not null references public.repair_orders (id) on delete cascade,
  storage_path     text not null unique check (char_length(storage_path) <= 300),
  kind             text not null default 'intake' check (kind in ('intake', 'diagnosis', 'delivery', 'other')),
  caption          text check (char_length(caption) <= 200),
  size_bytes       integer check (size_bytes > 0),
  uploaded_by      uuid references auth.users (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index repair_photos_order_idx on public.repair_photos (repair_order_id);

create table public.repair_parts (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants (id) on delete cascade,
  repair_order_id    uuid not null references public.repair_orders (id) on delete cascade,
  product_id         uuid references public.products (id) on delete restrict, -- null = repuesto externo, sin stock
  description        text not null check (char_length(description) between 1 and 160),
  quantity           numeric(12, 2) not null check (quantity > 0),
  unit_cost          numeric(12, 2) not null default 0 check (unit_cost >= 0),
  unit_price         numeric(12, 2) not null default 0 check (unit_price >= 0),
  stock_movement_id  uuid references public.stock_movements (id) on delete set null,
  reverted_at        timestamptz,
  reverted_by        uuid references auth.users (id) on delete set null,
  created_by         uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now()
);
create index repair_parts_order_idx on public.repair_parts (repair_order_id);
create index repair_parts_product_idx on public.repair_parts (tenant_id, product_id);

create table public.warranties (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  repair_order_id  uuid not null unique references public.repair_orders (id) on delete cascade,
  policy_id        uuid references public.warranty_policies (id) on delete set null,
  service_type     text check (char_length(service_type) <= 80),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null,
  conditions       text check (char_length(conditions) <= 4000),
  status           text not null default 'active' check (status in ('active', 'claimed', 'voided')),
  voided_reason    text check (char_length(voided_reason) <= 300),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (ends_at >= starts_at)
);
create index warranties_tenant_ends_idx on public.warranties (tenant_id, ends_at);
create trigger warranties_updated_at before update on public.warranties
  for each row execute function public.set_updated_at();

create table public.warranty_claims (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants (id) on delete cascade,
  warranty_id           uuid not null references public.warranties (id) on delete cascade,
  reported_at           timestamptz not null default now(),
  description           text not null check (char_length(description) between 3 and 2000),
  status                text not null default 'open' check (status in ('open', 'resolved', 'rejected')),
  resolution            text check (char_length(resolution) <= 2000),
  resolved_at           timestamptz,
  new_repair_order_id   uuid references public.repair_orders (id) on delete set null,
  created_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now()
);
create index warranty_claims_warranty_idx on public.warranty_claims (warranty_id);

create or replace function public.warranty_claims_before_write()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.warranties w where w.id = new.warranty_id and w.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    if exists (select 1 from public.warranties w where w.id = new.warranty_id and (w.status = 'voided' or w.ends_at < now())) then
      raise exception 'warranty_not_active';
    end if;
  end if;
  if new.status <> 'open' and new.resolved_at is null then new.resolved_at := now(); end if;
  return new;
end;
$$;
create trigger warranty_claims_before_write before insert or update on public.warranty_claims
  for each row execute function public.warranty_claims_before_write();

create or replace function public.warranty_claims_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.warranties set status = 'claimed' where id = new.warranty_id and status = 'active';
  return new;
end;
$$;
create trigger warranty_claims_after_insert after insert on public.warranty_claims
  for each row execute function public.warranty_claims_after_insert();

-- ---------------------------------------------------------------------------
-- Funciones transaccionales de reparaciones
-- ---------------------------------------------------------------------------

/**
 * Crea una orden (y el dispositivo, si es nuevo) en una sola transacción.
 * p_device: {brand, model, color, imei, serial_number} cuando p_device_id es null.
 * p_order:  {contact_phone, intake_condition, accessories, reported_issue, service_type,
 *            quoted_price, estimated_delivery_at, technician_id, warranty_policy_id,
 *            notes, customer_accepted}
 */
create or replace function public.create_repair_order(p_tenant uuid, p_customer uuid, p_device_id uuid, p_device jsonb, p_order jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_device uuid := p_device_id;
  v_seq bigint;
  v_prefix text;
  v_order uuid;
  v_policy public.warranty_policies%rowtype;
  v_limit integer;
begin
  perform public.assert_can(p_tenant, 'repairs:write');
  if not exists (select 1 from public.customers where id = p_customer and tenant_id = p_tenant) then
    raise exception 'invalid_reference';
  end if;

  -- Límite mensual de reparaciones del plan
  select (p.limits ->> 'max_repairs_month')::integer into v_limit
  from public.subscriptions s join public.subscription_plans p on p.id = s.plan_id where s.tenant_id = p_tenant;
  if v_limit is not null and (
    select count(*) from public.repair_orders where tenant_id = p_tenant and received_at >= date_trunc('month', now())
  ) >= v_limit then
    raise exception 'plan_limit_repairs';
  end if;

  if v_device is null then
    insert into public.devices (tenant_id, customer_id, brand, model, color, imei, serial_number)
    values (p_tenant, p_customer, trim(p_device ->> 'brand'), trim(p_device ->> 'model'),
            nullif(trim(p_device ->> 'color'), ''), nullif(regexp_replace(coalesce(p_device ->> 'imei', ''), '\D', '', 'g'), ''),
            nullif(trim(p_device ->> 'serial_number'), ''))
    returning id into v_device;
  elsif not exists (select 1 from public.devices where id = v_device and tenant_id = p_tenant and customer_id = p_customer) then
    raise exception 'invalid_reference';
  end if;

  if nullif(p_order ->> 'warranty_policy_id', '') is not null then
    select * into v_policy from public.warranty_policies where id = (p_order ->> 'warranty_policy_id')::uuid and tenant_id = p_tenant;
  else
    select * into v_policy from public.warranty_policies where tenant_id = p_tenant and is_default and is_active;
  end if;

  v_seq := public.next_counter(p_tenant, 'repair_order');
  select order_prefix into v_prefix from public.tenants where id = p_tenant;

  insert into public.repair_orders (
    tenant_id, seq, order_number, customer_id, device_id, contact_phone, intake_condition, accessories, reported_issue,
    service_type, quoted_price, estimated_delivery_at, technician_id, warranty_policy_id, warranty_days, notes,
    customer_accepted_at, created_by
  ) values (
    p_tenant, v_seq, v_prefix || '-' || lpad(v_seq::text, 6, '0'), p_customer, v_device,
    coalesce(nullif(trim(p_order ->> 'contact_phone'), ''), (select phone from public.customers where id = p_customer)),
    nullif(trim(p_order ->> 'intake_condition'), ''), nullif(trim(p_order ->> 'accessories'), ''),
    trim(p_order ->> 'reported_issue'), nullif(trim(p_order ->> 'service_type'), ''),
    nullif(p_order ->> 'quoted_price', '')::numeric, nullif(p_order ->> 'estimated_delivery_at', '')::timestamptz,
    nullif(p_order ->> 'technician_id', '')::uuid, v_policy.id, coalesce(v_policy.days, 0),
    nullif(trim(p_order ->> 'notes'), ''),
    case when (p_order ->> 'customer_accepted')::boolean then now() end, auth.uid()
  ) returning id into v_order;

  insert into public.repair_status_history (tenant_id, repair_order_id, from_status, to_status, note, changed_by)
  values (p_tenant, v_order, null, 'received', 'Equipo recibido', auth.uid());

  return v_order;
end;
$$;

/** Recalcula el costo de materiales de la orden (uso interno). */
create or replace function public.recalc_parts_cost(p_order uuid)
returns void language sql security definer set search_path = '' as $$
  update public.repair_orders set parts_cost = coalesce((
    select sum(round(quantity * unit_cost, 2)) from public.repair_parts where repair_order_id = p_order and reverted_at is null
  ), 0) where id = p_order;
$$;

/**
 * Agrega un repuesto a la orden. Con producto de inventario, descuenta el
 * stock en la misma transacción (falla si no alcanza). Sin producto, es un
 * repuesto externo con su costo informado.
 */
create or replace function public.add_repair_part(
  p_order uuid, p_product uuid, p_quantity numeric, p_unit_price numeric default null,
  p_description text default null, p_unit_cost numeric default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_p public.products%rowtype;
  v_part uuid := gen_random_uuid();
  v_mov uuid;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'repair_locked'; end if;
  if p_quantity is null or p_quantity <= 0 then raise exception 'invalid_quantity'; end if;

  if p_product is not null then
    select * into v_p from public.products where id = p_product and tenant_id = v_o.tenant_id;
    if not found then raise exception 'invalid_reference'; end if;
    v_mov := public.apply_stock_movement(p_product, 'repair_use', -p_quantity, null, 'repair_part', v_part,
                                         'Orden ' || v_o.order_number);
    insert into public.repair_parts (id, tenant_id, repair_order_id, product_id, description, quantity, unit_cost, unit_price, stock_movement_id, created_by)
    values (v_part, v_o.tenant_id, p_order, p_product, coalesce(nullif(trim(p_description), ''), v_p.name), p_quantity,
            v_p.avg_cost, coalesce(p_unit_price, v_p.sale_price), v_mov, auth.uid());
  else
    if char_length(trim(coalesce(p_description, ''))) = 0 then raise exception 'description_required'; end if;
    insert into public.repair_parts (id, tenant_id, repair_order_id, description, quantity, unit_cost, unit_price, created_by)
    values (v_part, v_o.tenant_id, p_order, trim(p_description), p_quantity, coalesce(p_unit_cost, 0), coalesce(p_unit_price, 0), auth.uid());
  end if;

  perform public.recalc_parts_cost(p_order);
  return v_part;
end;
$$;

/** Quita un repuesto de la orden y (opcionalmente) devuelve el stock. */
create or replace function public.remove_repair_part(p_part uuid, p_restock boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_part public.repair_parts%rowtype;
  v_o public.repair_orders%rowtype;
begin
  select * into v_part from public.repair_parts where id = p_part for update;
  if not found then raise exception 'not_found'; end if;
  select * into v_o from public.repair_orders where id = v_part.repair_order_id for update;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'repair_locked'; end if;
  if v_part.reverted_at is not null then raise exception 'already_reverted'; end if;

  if v_part.product_id is not null and p_restock then
    perform public.apply_stock_movement(v_part.product_id, 'repair_return', v_part.quantity, v_part.unit_cost, 'repair_part', v_part.id,
                                        'Devolución orden ' || v_o.order_number);
  end if;
  update public.repair_parts set reverted_at = now(), reverted_by = auth.uid() where id = p_part;
  perform public.recalc_parts_cost(v_o.id);
end;
$$;

/** Transiciones permitidas. Las órdenes entregadas y canceladas son finales. */
create or replace function public.repair_transition_allowed(p_from text, p_to text)
returns boolean language sql immutable set search_path = '' as $$
  select p_from <> p_to
     and p_from not in ('delivered', 'canceled')
     and p_to not in ('received', 'canceled')
     and (p_to <> 'delivered' or p_from = 'ready');
$$;

/**
 * Cambia el estado de una orden con historial.
 *   * 'quote_sent' / 'awaiting_approval' exigen un presupuesto.
 *   * Salir de 'quote_sent'/'awaiting_approval' hacia trabajo marca el presupuesto como aprobado.
 *   * 'delivered' exige importe final y saldo cero, salvo autorización explícita
 *     de alguien con 'repairs:deliver_with_debt' (queda registrada). Crea la garantía.
 *   * Para cancelar se usa cancel_repair_order().
 */
create or replace function public.change_repair_status(p_order uuid, p_status text, p_note text default null, p_allow_debt boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_balance numeric;
  v_policy public.warranty_policies%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if p_status = 'canceled' then raise exception 'use_cancel'; end if;
  if not public.repair_transition_allowed(v_o.status, p_status) then raise exception 'invalid_transition'; end if;

  if p_status in ('quote_sent', 'awaiting_approval') and v_o.quoted_price is null then
    raise exception 'quote_required';
  end if;

  if p_status = 'delivered' then
    if v_o.final_price is null then raise exception 'final_price_required'; end if;
    v_balance := v_o.final_price - v_o.amount_paid;
    if v_balance > 0 then
      if not p_allow_debt then raise exception 'delivery_requires_payment'; end if;
      if not public.has_permission(v_o.tenant_id, 'repairs:deliver_with_debt') then raise exception 'debt_not_authorized'; end if;
    end if;
    update public.repair_orders set status = 'delivered', delivered_at = now(),
      delivered_with_debt_by = case when v_balance > 0 then auth.uid() end
    where id = p_order;

    if v_o.warranty_days > 0 then
      select * into v_policy from public.warranty_policies where id = v_o.warranty_policy_id;
      insert into public.warranties (tenant_id, repair_order_id, policy_id, service_type, starts_at, ends_at, conditions)
      values (v_o.tenant_id, p_order, v_policy.id, coalesce(v_o.service_type, v_policy.service_type), now(),
              now() + make_interval(days => v_o.warranty_days), v_policy.conditions)
      on conflict (repair_order_id) do nothing;
    end if;
  else
    update public.repair_orders set status = p_status,
      quote_approved_at = case
        when v_o.status in ('quote_sent', 'awaiting_approval') and p_status in ('awaiting_parts', 'repairing', 'testing', 'ready')
        then coalesce(quote_approved_at, now()) else quote_approved_at end
    where id = p_order;
  end if;

  insert into public.repair_status_history (tenant_id, repair_order_id, from_status, to_status, note, changed_by)
  values (v_o.tenant_id, p_order, v_o.status, p_status,
          coalesce(left(nullif(trim(p_note), ''), 500), case when p_status = 'delivered' and v_balance > 0 then 'Entregado con saldo pendiente autorizado' end),
          auth.uid());
end;
$$;

/** Cancela la orden. Con p_restock devuelve al inventario los repuestos usados. */
create or replace function public.cancel_repair_order(p_order uuid, p_reason text, p_restock boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_part public.repair_parts%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'invalid_transition'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;

  for v_part in select * from public.repair_parts where repair_order_id = p_order and reverted_at is null for update loop
    if p_restock and v_part.product_id is not null then
      perform public.apply_stock_movement(v_part.product_id, 'repair_return', v_part.quantity, v_part.unit_cost, 'repair_part', v_part.id,
                                          'Cancelación orden ' || v_o.order_number);
      update public.repair_parts set reverted_at = now(), reverted_by = auth.uid() where id = v_part.id;
    end if;
  end loop;
  perform public.recalc_parts_cost(p_order);

  update public.repair_orders set status = 'canceled', canceled_reason = left(trim(p_reason), 500) where id = p_order;
  insert into public.repair_status_history (tenant_id, repair_order_id, from_status, to_status, note, changed_by)
  values (v_o.tenant_id, p_order, v_o.status, 'canceled', left(trim(p_reason), 500), auth.uid());
end;
$$;

/**
 * Eliminación controlada: solo órdenes sin pagos ni repuestos de inventario
 * activos, con permiso 'repairs:delete' y motivo. Queda en la auditoría con
 * la copia completa de la orden.
 */
create or replace function public.delete_repair_order(p_order uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_o public.repair_orders%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:delete');
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if v_o.amount_paid > 0 then raise exception 'repair_has_payments'; end if;
  if exists (select 1 from public.repair_parts where repair_order_id = p_order and product_id is not null and reverted_at is null) then
    raise exception 'repair_has_parts';
  end if;
  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, old_data, metadata)
  values (v_o.tenant_id, auth.uid(), 'delete', 'repair_orders', p_order::text, to_jsonb(v_o), jsonb_build_object('reason', left(p_reason, 300)));
  delete from public.repair_orders where id = p_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Datos por defecto de cada negocio nuevo
-- ---------------------------------------------------------------------------
create or replace function public.seed_operations_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.categories (tenant_id, name, sort_order)
  select new.id, n, o from unnest(array['Pantallas', 'Baterías', 'Módulos', 'Flex', 'Conectores', 'Cámaras', 'Parlantes',
                                        'Micrófonos', 'Herramientas', 'Accesorios', 'Otros']) with ordinality as t(n, o);
  insert into public.warranty_policies (tenant_id, name, days, conditions, is_default)
  values (new.id, 'Garantía estándar', 30,
          'Cubre únicamente la reparación realizada y los repuestos colocados. No cubre golpes, humedad, pantallas o equipos dañados por mal uso, ni intervenciones de terceros. Revisá y adaptá estas condiciones a tu negocio y a la normativa vigente.',
          true);
  return new;
end;
$$;
create trigger tenants_seed_operations after insert on public.tenants
  for each row execute function public.seed_operations_defaults();

-- ---------------------------------------------------------------------------
-- Auditoría
-- ---------------------------------------------------------------------------
create trigger customers_audit after insert or update or delete on public.customers for each row execute function public.audit_row();
create trigger devices_audit after update or delete on public.devices for each row execute function public.audit_row();
create trigger repair_orders_audit after insert or update on public.repair_orders for each row execute function public.audit_row();
create trigger repair_parts_audit after insert or update on public.repair_parts for each row execute function public.audit_row();
create trigger products_audit after insert or update or delete on public.products for each row execute function public.audit_row();
create trigger warranty_policies_audit after insert or update or delete on public.warranty_policies for each row execute function public.audit_row();
create trigger warranties_audit after insert or update on public.warranties for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.customers enable row level security;
alter table public.devices enable row level security;
alter table public.categories enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.stock_movements enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_items enable row level security;
alter table public.warranty_policies enable row level security;
alter table public.repair_orders enable row level security;
alter table public.repair_status_history enable row level security;
alter table public.repair_photos enable row level security;
alter table public.repair_parts enable row level security;
alter table public.warranties enable row level security;
alter table public.warranty_claims enable row level security;

-- Clientes: leer con customers:read; quien gestiona reparaciones también los ve (para elegir el cliente).
create policy customers_select on public.customers for select to authenticated
  using (tenant_id in (select public.my_tenants('customers:read')));
create policy customers_insert on public.customers for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('customers:write')));
create policy customers_update on public.customers for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('customers:write')))
  with check (tenant_id in (select public.my_writable_tenants('customers:write')));
create policy customers_delete on public.customers for delete to authenticated
  using (tenant_id in (select public.my_writable_tenants('customers:delete')));

create policy devices_select on public.devices for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')) or tenant_id in (select public.my_tenants('customers:read')));
create policy devices_insert on public.devices for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('repairs:write')));
create policy devices_update on public.devices for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('repairs:write')))
  with check (tenant_id in (select public.my_writable_tenants('repairs:write')));

create policy categories_select on public.categories for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy categories_write on public.categories for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('inventory:write')))
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));

create policy suppliers_select on public.suppliers for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy suppliers_write on public.suppliers for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('inventory:write')))
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));

create policy products_select on public.products for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy products_insert on public.products for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));
create policy products_update on public.products for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('inventory:write')))
  with check (tenant_id in (select public.my_writable_tenants('inventory:write')));

create policy stock_movements_select on public.stock_movements for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));

create policy purchases_select on public.purchases for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));
create policy purchase_items_select on public.purchase_items for select to authenticated
  using (tenant_id in (select public.my_tenants('inventory:read')));

create policy warranty_policies_select on public.warranty_policies for select to authenticated
  using (tenant_id in (select public.my_tenants('warranties:read')) or tenant_id in (select public.my_tenants('repairs:read')));
create policy warranty_policies_write on public.warranty_policies for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('settings:manage')))
  with check (tenant_id in (select public.my_writable_tenants('settings:manage')));

create policy repair_orders_select on public.repair_orders for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));
create policy repair_orders_update on public.repair_orders for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('repairs:write')))
  with check (tenant_id in (select public.my_writable_tenants('repairs:write')));

create policy repair_status_history_select on public.repair_status_history for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));

create policy repair_photos_select on public.repair_photos for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));
create policy repair_photos_insert on public.repair_photos for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('repairs:write'))
              and exists (select 1 from public.repair_orders o where o.id = repair_order_id and o.tenant_id = repair_photos.tenant_id));
create policy repair_photos_delete on public.repair_photos for delete to authenticated
  using (tenant_id in (select public.my_writable_tenants('repairs:write')));

create policy repair_parts_select on public.repair_parts for select to authenticated
  using (tenant_id in (select public.my_tenants('repairs:read')));

create policy warranties_select on public.warranties for select to authenticated
  using (tenant_id in (select public.my_tenants('warranties:read')));
create policy warranties_update on public.warranties for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('warranties:write')))
  with check (tenant_id in (select public.my_writable_tenants('warranties:write')));

create policy warranty_claims_select on public.warranty_claims for select to authenticated
  using (tenant_id in (select public.my_tenants('warranties:read')));
create policy warranty_claims_insert on public.warranty_claims for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('warranties:write')));
create policy warranty_claims_update on public.warranty_claims for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('warranties:write')))
  with check (tenant_id in (select public.my_writable_tenants('warranties:write')));

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------
revoke all on table public.customers, public.devices, public.categories, public.suppliers, public.products,
  public.stock_movements, public.purchases, public.purchase_items, public.warranty_policies, public.repair_orders,
  public.repair_status_history, public.repair_photos, public.repair_parts, public.warranties, public.warranty_claims
from anon, authenticated;

grant select, delete on public.customers to authenticated;
grant insert (tenant_id, full_name, phone, email, document_id, notes, tags, segment, contact_preference, marketing_consent, referred_by)
  on public.customers to authenticated;
grant update (full_name, phone, email, document_id, notes, tags, segment, contact_preference, marketing_consent, referred_by, archived_at)
  on public.customers to authenticated;

grant select on public.devices to authenticated;
grant insert (tenant_id, customer_id, brand, model, color, imei, serial_number, notes) on public.devices to authenticated;
grant update (brand, model, color, imei, serial_number, notes) on public.devices to authenticated;

grant select, insert, update, delete on public.categories, public.suppliers to authenticated;

grant select on public.products to authenticated;
grant insert (tenant_id, sku, name, category_id, compatible_brand, compatible_model, supplier_id, purchase_price, sale_price, stock, min_stock, location, is_active)
  on public.products to authenticated;
grant update (sku, name, category_id, compatible_brand, compatible_model, supplier_id, sale_price, min_stock, location, is_active)
  on public.products to authenticated;

grant select on public.stock_movements, public.purchases, public.purchase_items to authenticated;
grant select, insert, update, delete on public.warranty_policies to authenticated;

grant select on public.repair_orders to authenticated;
grant update (contact_phone, intake_condition, accessories, reported_issue, diagnosis, work_performed, service_type, labor_cost,
              quoted_price, final_price, technician_id, estimated_delivery_at, warranty_policy_id, warranty_days, notes, customer_accepted_at)
  on public.repair_orders to authenticated;

grant select on public.repair_status_history, public.repair_parts to authenticated;
grant select, delete on public.repair_photos to authenticated;
grant insert (tenant_id, repair_order_id, storage_path, kind, caption, size_bytes) on public.repair_photos to authenticated;

grant select on public.warranties to authenticated;
grant update (status, voided_reason, conditions) on public.warranties to authenticated;
grant select on public.warranty_claims to authenticated;
grant insert (tenant_id, warranty_id, reported_at, description) on public.warranty_claims to authenticated;
grant update (status, resolution, new_repair_order_id) on public.warranty_claims to authenticated;

revoke all on function
  public.normalize_phone(text), public.search_text(text), public.customers_before_write(),
  public.find_customer_duplicates(uuid, text, text, text, uuid), public.devices_before_write(), public.products_before_write(),
  public.apply_stock_movement(uuid, text, numeric, numeric, text, uuid, text), public.products_initial_stock(),
  public.adjust_stock(uuid, numeric, text, numeric), public.repair_total(public.repair_orders), public.repair_orders_before_write(),
  public.warranty_claims_before_write(), public.warranty_claims_after_insert(),
  public.create_repair_order(uuid, uuid, uuid, jsonb, jsonb), public.recalc_parts_cost(uuid),
  public.add_repair_part(uuid, uuid, numeric, numeric, text, numeric), public.remove_repair_part(uuid, boolean),
  public.repair_transition_allowed(text, text), public.change_repair_status(uuid, text, text, boolean),
  public.cancel_repair_order(uuid, text, boolean), public.delete_repair_order(uuid, text), public.seed_operations_defaults()
from public, anon, authenticated;

grant execute on function
  public.normalize_phone(text), public.search_text(text), public.find_customer_duplicates(uuid, text, text, text, uuid),
  public.adjust_stock(uuid, numeric, text, numeric), public.repair_total(public.repair_orders),
  public.create_repair_order(uuid, uuid, uuid, jsonb, jsonb), public.add_repair_part(uuid, uuid, numeric, numeric, text, numeric),
  public.remove_repair_part(uuid, boolean), public.repair_transition_allowed(text, text),
  public.change_repair_status(uuid, text, text, boolean), public.cancel_repair_order(uuid, text, boolean),
  public.delete_repair_order(uuid, text)
to authenticated;

-- ═══ 20261215000003_finance.sql ═══
-- =============================================================================
-- NEXUS REPAIR 2.0 — 0003 Finanzas
-- Métodos de pago, cajas, pagos (parciales), egresos, ventas de mostrador,
-- compras a proveedores y el libro unificado financial_transactions (vista).
--
-- Conceptos (ver docs/ARQUITECTURA.md §4)
--   * Cobrado: pagos no anulados. Un pago parcial NO es facturación nueva:
--     la orden factura una sola vez (su importe final, al entregarse).
--   * repair_orders.amount_paid se mantiene por trigger y no es editable.
--   * Ningún pago ni egreso se borra: se anula con motivo.
-- =============================================================================

create table public.payment_methods (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  kind        text not null check (kind in ('cash', 'transfer', 'mercadopago', 'card', 'other')),
  name        text not null check (char_length(name) between 2 and 40),
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  unique (tenant_id, name)
);

-- ---------------------------------------------------------------------------
-- Cajas (una abierta por negocio)
-- ---------------------------------------------------------------------------
create table public.cash_registers (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants (id) on delete cascade,
  opened_at        timestamptz not null default now(),
  opened_by        uuid references auth.users (id) on delete set null,
  opening_amount   numeric(12, 2) not null default 0 check (opening_amount >= 0),
  closed_at        timestamptz,
  closed_by        uuid references auth.users (id) on delete set null,
  expected_amount  numeric(12, 2),
  counted_amount   numeric(12, 2) check (counted_amount >= 0),
  difference       numeric(12, 2),
  notes            text check (char_length(notes) <= 1000)
);
create unique index cash_registers_one_open on public.cash_registers (tenant_id) where closed_at is null;
create index cash_registers_tenant_idx on public.cash_registers (tenant_id, opened_at desc);

-- ---------------------------------------------------------------------------
-- Ventas de mostrador
-- ---------------------------------------------------------------------------
create table public.sales (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  number       text not null,
  customer_id  uuid references public.customers (id) on delete set null,
  sold_at      timestamptz not null default now(),
  total        numeric(12, 2) not null check (total >= 0),
  cost_total   numeric(12, 2) not null default 0 check (cost_total >= 0),
  status       text not null default 'completed' check (status in ('completed', 'voided')),
  voided_at    timestamptz,
  void_reason  text check (char_length(void_reason) <= 300),
  notes        text check (char_length(notes) <= 1000),
  created_by   uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (tenant_id, number)
);
create index sales_tenant_idx on public.sales (tenant_id, sold_at desc);

create table public.sale_items (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants (id) on delete cascade,
  sale_id      uuid not null references public.sales (id) on delete cascade,
  product_id   uuid references public.products (id) on delete restrict,
  description  text not null check (char_length(description) between 1 and 160),
  quantity     numeric(12, 2) not null check (quantity > 0),
  unit_price   numeric(12, 2) not null check (unit_price >= 0),
  unit_cost    numeric(12, 2) not null default 0 check (unit_cost >= 0)
);
create index sale_items_sale_idx on public.sale_items (sale_id);

-- ---------------------------------------------------------------------------
-- Pagos recibidos (dinero que entra)
-- ---------------------------------------------------------------------------
create table public.payments (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  repair_order_id   uuid references public.repair_orders (id) on delete restrict,
  sale_id           uuid references public.sales (id) on delete restrict,
  customer_id       uuid references public.customers (id) on delete set null,
  amount            numeric(12, 2) not null check (amount > 0),
  method_id         uuid not null references public.payment_methods (id),
  paid_at           timestamptz not null default now(),
  cash_register_id  uuid references public.cash_registers (id) on delete set null,
  reference         text check (char_length(reference) <= 80),
  notes             text check (char_length(notes) <= 500),
  idempotency_key   text check (char_length(idempotency_key) <= 80),
  voided_at         timestamptz,
  voided_by         uuid references auth.users (id) on delete set null,
  void_reason       text check (char_length(void_reason) <= 300),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  check (num_nonnulls(repair_order_id, sale_id) <= 1)
);
create index payments_tenant_idx on public.payments (tenant_id, paid_at desc);
create index payments_order_idx on public.payments (repair_order_id) where repair_order_id is not null;
create index payments_customer_idx on public.payments (tenant_id, customer_id);
create unique index payments_idempotency on public.payments (tenant_id, idempotency_key) where idempotency_key is not null;

-- ---------------------------------------------------------------------------
-- Egresos (dinero que sale). scope = personal no afecta la ganancia del negocio.
-- ---------------------------------------------------------------------------
create table public.expenses (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete cascade,
  category          text not null check (category in ('parts_purchase', 'rent', 'utilities', 'salaries', 'taxes', 'tools',
                                                       'marketing', 'software', 'transport', 'withdrawal', 'other')),
  scope             text not null default 'business' check (scope in ('business', 'personal')),
  description       text not null check (char_length(description) between 2 and 200),
  amount            numeric(12, 2) not null check (amount > 0),
  spent_at          timestamptz not null default now(),
  method_id         uuid not null references public.payment_methods (id),
  cash_register_id  uuid references public.cash_registers (id) on delete set null,
  supplier_id       uuid references public.suppliers (id) on delete set null,
  purchase_id       uuid references public.purchases (id) on delete set null,
  voided_at         timestamptz,
  voided_by         uuid references auth.users (id) on delete set null,
  void_reason       text check (char_length(void_reason) <= 300),
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now()
);
create index expenses_tenant_idx on public.expenses (tenant_id, spent_at desc);

/** Valida referencias del mismo tenant, asocia la caja abierta si el medio es efectivo. */
create or replace function public.expenses_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
    if old.voided_at is not null then raise exception 'record_voided'; end if;
    if new.voided_at is not null then
      new.voided_by := auth.uid();
      if char_length(trim(coalesce(new.void_reason, ''))) < 3 then raise exception 'reason_required'; end if;
    end if;
    return new;
  end if;
  if not exists (select 1 from public.payment_methods m where m.id = new.method_id and m.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  new.voided_at := null;
  if (select kind from public.payment_methods where id = new.method_id) = 'cash' then
    new.cash_register_id := (select id from public.cash_registers where tenant_id = new.tenant_id and closed_at is null);
  else
    new.cash_register_id := null;
  end if;
  return new;
end;
$$;
create trigger expenses_before_write before insert or update on public.expenses
  for each row execute function public.expenses_before_write();

-- ---------------------------------------------------------------------------
-- Saldo pagado de la orden (derivado, no editable)
-- ---------------------------------------------------------------------------
create or replace function public.sync_repair_amount_paid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order uuid := coalesce(new.repair_order_id, old.repair_order_id);
begin
  if v_order is not null then
    update public.repair_orders set amount_paid = coalesce((
      select sum(amount) from public.payments where repair_order_id = v_order and voided_at is null
    ), 0) where id = v_order;
  end if;
  return null;
end;
$$;
create trigger payments_sync_amount_paid after insert or update of voided_at on public.payments
  for each row execute function public.sync_repair_amount_paid();

-- ---------------------------------------------------------------------------
-- Funciones transaccionales
-- ---------------------------------------------------------------------------

/**
 * Registra un pago (total o parcial) de una orden. No permite cobrar más que
 * el saldo cuando la orden ya tiene importe. Idempotente con p_idempotency_key
 * (reintentos de red no duplican el cobro).
 */
create or replace function public.register_payment(
  p_order uuid, p_amount numeric, p_method uuid, p_reference text default null, p_notes text default null,
  p_idempotency_key text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_o public.repair_orders%rowtype;
  v_id uuid;
  v_total numeric;
  v_kind text;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'payments:register');

  if p_idempotency_key is not null then
    select id into v_id from public.payments where tenant_id = v_o.tenant_id and idempotency_key = p_idempotency_key;
    if v_id is not null then return v_id; end if;
  end if;

  if v_o.status = 'canceled' then raise exception 'repair_canceled'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  select kind into v_kind from public.payment_methods where id = p_method and tenant_id = v_o.tenant_id and is_active;
  if v_kind is null then raise exception 'invalid_reference'; end if;

  v_total := public.repair_total(v_o);
  if v_total > 0 and v_o.amount_paid + p_amount > v_total then raise exception 'payment_exceeds_balance'; end if;

  insert into public.payments (tenant_id, repair_order_id, customer_id, amount, method_id, cash_register_id, reference, notes, idempotency_key, created_by)
  values (v_o.tenant_id, p_order, v_o.customer_id, round(p_amount, 2), p_method,
          case when v_kind = 'cash' then (select id from public.cash_registers where tenant_id = v_o.tenant_id and closed_at is null) end,
          nullif(trim(p_reference), ''), nullif(trim(p_notes), ''), p_idempotency_key, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.void_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_p public.payments%rowtype;
begin
  select * into v_p from public.payments where id = p_payment for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_p.tenant_id, 'payments:void');
  if v_p.voided_at is not null then raise exception 'record_voided'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if v_p.sale_id is not null then raise exception 'void_sale_instead'; end if;
  if v_p.cash_register_id is not null and exists (select 1 from public.cash_registers where id = v_p.cash_register_id and closed_at is not null) then
    raise exception 'cash_register_closed';
  end if;
  update public.payments set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300) where id = p_payment;
end;
$$;

/**
 * Venta de mostrador: descuenta stock, registra la venta y su pago en una
 * sola transacción.
 * p_items: [{product_id?, description?, quantity, unit_price}]
 */
create or replace function public.create_sale(p_tenant uuid, p_customer uuid, p_items jsonb, p_method uuid, p_notes text default null, p_idempotency_key text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_sale uuid := gen_random_uuid();
  v_item jsonb;
  v_p public.products%rowtype;
  v_qty numeric;
  v_price numeric;
  v_total numeric := 0;
  v_cost numeric := 0;
  v_kind text;
  v_existing uuid;
begin
  perform public.assert_can(p_tenant, 'payments:register');
  if p_idempotency_key is not null then
    select sale_id into v_existing from public.payments where tenant_id = p_tenant and idempotency_key = p_idempotency_key;
    if v_existing is not null then return v_existing; end if;
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'items_required'; end if;
  if p_customer is not null and not exists (select 1 from public.customers where id = p_customer and tenant_id = p_tenant) then
    raise exception 'invalid_reference';
  end if;
  select kind into v_kind from public.payment_methods where id = p_method and tenant_id = p_tenant and is_active;
  if v_kind is null then raise exception 'invalid_reference'; end if;

  insert into public.sales (id, tenant_id, number, customer_id, total, notes, created_by)
  values (v_sale, p_tenant, 'V-' || lpad(public.next_counter(p_tenant, 'sale')::text, 6, '0'), p_customer, 0, nullif(trim(p_notes), ''), auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_price := (v_item ->> 'unit_price')::numeric;
    if v_qty is null or v_qty <= 0 or v_price is null or v_price < 0 then raise exception 'invalid_quantity'; end if;
    if nullif(v_item ->> 'product_id', '') is not null then
      select * into v_p from public.products where id = (v_item ->> 'product_id')::uuid and tenant_id = p_tenant;
      if not found then raise exception 'invalid_reference'; end if;
      perform public.apply_stock_movement(v_p.id, 'sale', -v_qty, null, 'sale', v_sale, 'Venta');
      insert into public.sale_items (tenant_id, sale_id, product_id, description, quantity, unit_price, unit_cost)
      values (p_tenant, v_sale, v_p.id, v_p.name, v_qty, v_price, v_p.avg_cost);
      v_cost := v_cost + round(v_qty * v_p.avg_cost, 2);
    else
      if char_length(trim(coalesce(v_item ->> 'description', ''))) = 0 then raise exception 'description_required'; end if;
      insert into public.sale_items (tenant_id, sale_id, description, quantity, unit_price)
      values (p_tenant, v_sale, left(trim(v_item ->> 'description'), 160), v_qty, v_price);
    end if;
    v_total := v_total + round(v_qty * v_price, 2);
  end loop;

  update public.sales set total = v_total, cost_total = v_cost where id = v_sale;
  if v_total > 0 then
    insert into public.payments (tenant_id, sale_id, customer_id, amount, method_id, cash_register_id, idempotency_key, created_by)
    values (p_tenant, v_sale, p_customer, v_total, p_method,
            case when v_kind = 'cash' then (select id from public.cash_registers where tenant_id = p_tenant and closed_at is null) end,
            p_idempotency_key, auth.uid());
  end if;
  return v_sale;
end;
$$;

/** Anula una venta: devuelve el stock y anula su pago. */
create or replace function public.void_sale(p_sale uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_s public.sales%rowtype;
  v_item public.sale_items%rowtype;
begin
  select * into v_s from public.sales where id = p_sale for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_s.tenant_id, 'payments:void');
  if v_s.status = 'voided' then raise exception 'record_voided'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  for v_item in select * from public.sale_items where sale_id = p_sale and product_id is not null loop
    perform public.apply_stock_movement(v_item.product_id, 'sale_return', v_item.quantity, v_item.unit_cost, 'sale', p_sale, 'Anulación ' || v_s.number);
  end loop;
  update public.payments set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300)
  where sale_id = p_sale and voided_at is null;
  update public.sales set status = 'voided', voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p_sale;
end;
$$;

/**
 * Compra a proveedor: ingresa stock, recalcula costo promedio y, si se pagó,
 * registra el egreso. p_items: [{product_id, quantity, unit_cost}]
 */
create or replace function public.register_purchase(
  p_tenant uuid, p_supplier uuid, p_items jsonb, p_purchased_at date default current_date,
  p_invoice_ref text default null, p_notes text default null, p_paid_method uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_purchase uuid := gen_random_uuid();
  v_item jsonb;
  v_qty numeric;
  v_cost numeric;
  v_total numeric := 0;
  v_number text;
begin
  perform public.assert_can(p_tenant, 'inventory:write');
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'items_required'; end if;
  if p_supplier is not null and not exists (select 1 from public.suppliers where id = p_supplier and tenant_id = p_tenant) then
    raise exception 'invalid_reference';
  end if;
  if p_paid_method is not null then
    perform public.assert_can(p_tenant, 'expenses:write');
  end if;

  v_number := 'C-' || lpad(public.next_counter(p_tenant, 'purchase')::text, 6, '0');
  insert into public.purchases (id, tenant_id, number, supplier_id, purchased_at, invoice_ref, notes, created_by)
  values (v_purchase, p_tenant, v_number, p_supplier, coalesce(p_purchased_at, current_date),
          nullif(trim(p_invoice_ref), ''), nullif(trim(p_notes), ''), auth.uid());

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item ->> 'quantity')::numeric;
    v_cost := (v_item ->> 'unit_cost')::numeric;
    if v_qty is null or v_qty <= 0 or v_cost is null or v_cost < 0 then raise exception 'invalid_quantity'; end if;
    if not exists (select 1 from public.products where id = (v_item ->> 'product_id')::uuid and tenant_id = p_tenant) then
      raise exception 'invalid_reference';
    end if;
    insert into public.purchase_items (tenant_id, purchase_id, product_id, quantity, unit_cost)
    values (p_tenant, v_purchase, (v_item ->> 'product_id')::uuid, v_qty, v_cost);
    perform public.apply_stock_movement((v_item ->> 'product_id')::uuid, 'purchase', v_qty, v_cost, 'purchase', v_purchase, v_number);
    v_total := v_total + round(v_qty * v_cost, 2);
  end loop;
  update public.purchases set total = v_total where id = v_purchase;

  if p_paid_method is not null and v_total > 0 then
    insert into public.expenses (tenant_id, category, description, amount, method_id, supplier_id, purchase_id)
    values (p_tenant, 'parts_purchase', 'Compra ' || v_number, v_total, p_paid_method, p_supplier, v_purchase);
  end if;
  return v_purchase;
end;
$$;

-- ---------------------------------------------------------------------------
-- Caja
-- ---------------------------------------------------------------------------
create or replace function public.open_cash_register(p_tenant uuid, p_opening_amount numeric)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.assert_can(p_tenant, 'cash:operate');
  if p_opening_amount is null or p_opening_amount < 0 then raise exception 'invalid_amount'; end if;
  if exists (select 1 from public.cash_registers where tenant_id = p_tenant and closed_at is null) then
    raise exception 'cash_register_already_open';
  end if;
  insert into public.cash_registers (tenant_id, opened_by, opening_amount) values (p_tenant, auth.uid(), round(p_opening_amount, 2))
  returning id into v_id;
  return v_id;
end;
$$;

/** Efectivo esperado: apertura + cobros en efectivo − egresos en efectivo (no anulados). */
create or replace function public.cash_register_expected(p_register uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select r.opening_amount
    + coalesce((select sum(amount) from public.payments where cash_register_id = r.id and voided_at is null), 0)
    - coalesce((select sum(amount) from public.expenses where cash_register_id = r.id and voided_at is null), 0)
  from public.cash_registers r where r.id = p_register
    and r.tenant_id in (select public.my_tenants('cash:operate') union select public.my_tenants('finance:read'));
$$;

create or replace function public.close_cash_register(p_register uuid, p_counted numeric, p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_r public.cash_registers%rowtype;
  v_expected numeric;
begin
  select * into v_r from public.cash_registers where id = p_register for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_r.tenant_id, 'cash:operate');
  if v_r.closed_at is not null then raise exception 'cash_register_closed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'invalid_amount'; end if;
  v_expected := public.cash_register_expected(p_register);
  update public.cash_registers set closed_at = now(), closed_by = auth.uid(), expected_amount = v_expected,
    counted_amount = round(p_counted, 2), difference = round(p_counted, 2) - v_expected, notes = nullif(trim(p_notes), '')
  where id = p_register;
end;
$$;

-- ---------------------------------------------------------------------------
-- Libro unificado (vista con los permisos de quien consulta)
-- ---------------------------------------------------------------------------
create view public.financial_transactions with (security_invoker = true) as
  select p.id, p.tenant_id, 'income'::text as kind,
         case when p.sale_id is not null then 'sale' else 'repair' end as category,
         'business'::text as scope, p.amount, p.paid_at as occurred_at, p.method_id, p.cash_register_id,
         'payment'::text as source_type, p.id as source_id, coalesce(p.repair_order_id, p.sale_id) as reference_id,
         p.customer_id, p.reference as description, p.voided_at
  from public.payments p
  union all
  select e.id, e.tenant_id, 'expense', e.category, e.scope, e.amount, e.spent_at, e.method_id, e.cash_register_id,
         'expense', e.id, e.purchase_id, null, e.description, e.voided_at
  from public.expenses e;

/**
 * Resumen financiero de un período [p_from, p_to) para el tenant.
 * Requiere finance:read. Ver la definición de cada concepto en la cabecera.
 */
create or replace function public.finance_summary(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_repairs_revenue numeric; v_repairs_parts numeric; v_repairs_count integer;
  v_sales_revenue numeric; v_sales_cost numeric;
  v_expenses numeric; v_personal numeric; v_collected numeric; v_receivable numeric;
begin
  if not public.has_permission(p_tenant, 'finance:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '3700 days' then raise exception 'invalid_range'; end if;

  select coalesce(sum(final_price), 0), coalesce(sum(parts_cost), 0), count(*) into v_repairs_revenue, v_repairs_parts, v_repairs_count
  from public.repair_orders where tenant_id = p_tenant and status = 'delivered' and delivered_at >= p_from and delivered_at < p_to;

  select coalesce(sum(total), 0), coalesce(sum(cost_total), 0) into v_sales_revenue, v_sales_cost
  from public.sales where tenant_id = p_tenant and status = 'completed' and sold_at >= p_from and sold_at < p_to;

  -- Las compras de repuestos son inventario (se reflejan como costo al usarse): no se restan como gasto operativo.
  select coalesce(sum(amount) filter (where scope = 'business' and category <> 'parts_purchase'), 0),
         coalesce(sum(amount) filter (where scope = 'personal'), 0)
  into v_expenses, v_personal
  from public.expenses where tenant_id = p_tenant and voided_at is null and spent_at >= p_from and spent_at < p_to;

  select coalesce(sum(amount), 0) into v_collected
  from public.payments where tenant_id = p_tenant and voided_at is null and paid_at >= p_from and paid_at < p_to;

  select coalesce(sum(public.repair_total(o) - o.amount_paid), 0) into v_receivable
  from public.repair_orders o where o.tenant_id = p_tenant and o.status = 'delivered' and public.repair_total(o) > o.amount_paid;

  return jsonb_build_object(
    'revenue', v_repairs_revenue + v_sales_revenue,
    'repairs_revenue', v_repairs_revenue,
    'repairs_delivered', v_repairs_count,
    'sales_revenue', v_sales_revenue,
    'materials_cost', v_repairs_parts + v_sales_cost,
    'operating_expenses', v_expenses,
    'personal_expenses', v_personal,
    'estimated_profit', v_repairs_revenue + v_sales_revenue - v_repairs_parts - v_sales_cost - v_expenses,
    'collected', v_collected,
    'receivable', v_receivable
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Datos por defecto
-- ---------------------------------------------------------------------------
create or replace function public.seed_finance_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payment_methods (tenant_id, kind, name, sort_order) values
    (new.id, 'cash', 'Efectivo', 1),
    (new.id, 'transfer', 'Transferencia', 2),
    (new.id, 'mercadopago', 'Mercado Pago', 3),
    (new.id, 'card', 'Tarjeta', 4);
  return new;
end;
$$;
create trigger tenants_seed_finance after insert on public.tenants
  for each row execute function public.seed_finance_defaults();

-- ---------------------------------------------------------------------------
-- Auditoría
-- ---------------------------------------------------------------------------
create trigger payments_audit after insert or update on public.payments for each row execute function public.audit_row();
create trigger expenses_audit after insert or update on public.expenses for each row execute function public.audit_row();
create trigger sales_audit after insert or update on public.sales for each row execute function public.audit_row();
create trigger cash_registers_audit after insert or update on public.cash_registers for each row execute function public.audit_row();
create trigger payment_methods_audit after insert or update or delete on public.payment_methods for each row execute function public.audit_row();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.payment_methods enable row level security;
alter table public.cash_registers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;

create policy payment_methods_select on public.payment_methods for select to authenticated
  using (tenant_id in (select public.my_member_tenants()));
create policy payment_methods_write on public.payment_methods for all to authenticated
  using (tenant_id in (select public.my_writable_tenants('settings:manage')))
  with check (tenant_id in (select public.my_writable_tenants('settings:manage')));

create policy cash_registers_select on public.cash_registers for select to authenticated
  using (tenant_id in (select public.my_tenants('cash:operate')) or tenant_id in (select public.my_tenants('finance:read')));

create policy sales_select on public.sales for select to authenticated
  using (tenant_id in (select public.my_tenants('payments:register')) or tenant_id in (select public.my_tenants('finance:read')));
create policy sale_items_select on public.sale_items for select to authenticated
  using (tenant_id in (select public.my_tenants('payments:register')) or tenant_id in (select public.my_tenants('finance:read')));

create policy payments_select on public.payments for select to authenticated
  using (tenant_id in (select public.my_tenants('payments:register')) or tenant_id in (select public.my_tenants('finance:read')));

create policy expenses_select on public.expenses for select to authenticated
  using (tenant_id in (select public.my_tenants('finance:read')) or tenant_id in (select public.my_tenants('expenses:write')));
create policy expenses_insert on public.expenses for insert to authenticated
  with check (tenant_id in (select public.my_writable_tenants('expenses:write')));
-- Solo anular (columnas voided_at / void_reason); finance:read + expenses:write
create policy expenses_update on public.expenses for update to authenticated
  using (tenant_id in (select public.my_writable_tenants('expenses:write')))
  with check (tenant_id in (select public.my_writable_tenants('expenses:write')));

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------
revoke all on table public.payment_methods, public.cash_registers, public.sales, public.sale_items, public.payments, public.expenses
from anon, authenticated;
revoke all on public.financial_transactions from anon, authenticated;

grant select on public.payment_methods to authenticated;
grant insert (tenant_id, kind, name, is_active, sort_order) on public.payment_methods to authenticated;
grant update (name, is_active, sort_order) on public.payment_methods to authenticated;
grant select on public.cash_registers, public.sales, public.sale_items, public.payments to authenticated;
grant select on public.expenses to authenticated;
grant insert (tenant_id, category, scope, description, amount, spent_at, method_id, supplier_id) on public.expenses to authenticated;
grant update (voided_at, void_reason) on public.expenses to authenticated;
grant select on public.financial_transactions to authenticated;

revoke all on function
  public.expenses_before_write(), public.sync_repair_amount_paid(),
  public.register_payment(uuid, numeric, uuid, text, text, text), public.void_payment(uuid, text),
  public.create_sale(uuid, uuid, jsonb, uuid, text, text), public.void_sale(uuid, text),
  public.register_purchase(uuid, uuid, jsonb, date, text, text, uuid),
  public.open_cash_register(uuid, numeric), public.cash_register_expected(uuid), public.close_cash_register(uuid, numeric, text),
  public.finance_summary(uuid, timestamptz, timestamptz), public.seed_finance_defaults()
from public, anon, authenticated;

grant execute on function
  public.register_payment(uuid, numeric, uuid, text, text, text), public.void_payment(uuid, text),
  public.create_sale(uuid, uuid, jsonb, uuid, text, text), public.void_sale(uuid, text),
  public.register_purchase(uuid, uuid, jsonb, date, text, text, uuid),
  public.open_cash_register(uuid, numeric), public.cash_register_expected(uuid), public.close_cash_register(uuid, numeric, text),
  public.finance_summary(uuid, timestamptz, timestamptz)
to authenticated;

-- ═══ 20261215000004_storage.sql ═══
-- =============================================================================
-- NEXUS REPAIR 2.0 — 0004 Storage
-- Bucket PRIVADO "nexus". Rutas: <tenant_id>/repairs/<order_id>/<archivo>
-- El primer segmento de la ruta es el tenant: las políticas lo validan contra
-- los permisos del usuario. Las descargas se hacen con URLs firmadas cortas.
-- (Se omite en un Postgres sin el esquema storage de Supabase, p. ej. tests.)
-- =============================================================================

do $migration$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects no existe: se omite la configuración de Storage';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('nexus', 'nexus', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  execute $p$
    create policy nexus_read on storage.objects for select to authenticated
    using (bucket_id = 'nexus' and (storage.foldername(name))[1] in (select t::text from public.my_tenants('repairs:read') t))
  $p$;
  execute $p$
    create policy nexus_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'nexus' and (storage.foldername(name))[1] in (select t::text from public.my_writable_tenants('repairs:write') t))
  $p$;
  execute $p$
    create policy nexus_delete on storage.objects for delete to authenticated
    using (bucket_id = 'nexus' and (storage.foldername(name))[1] in (select t::text from public.my_writable_tenants('repairs:write') t))
  $p$;
end
$migration$;

-- ═══ 20261216000005_phase2.sql ═══
-- ═══════════════════════════════════════════════════════════════════════════
-- NEXUS REPAIR — Fase 2: soporte de las pantallas de operación
--   * Firma del cliente en la recepción (imagen en Storage, ruta validada).
--   * Rutas de fotos atadas al negocio.
--   * Búsquedas de clientes y órdenes (con RLS del usuario).
--   * Resumen del panel principal.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- Firma de recepción
-- ---------------------------------------------------------------------------
alter table public.repair_orders
  add column intake_signature_path text check (char_length(intake_signature_path) <= 300),
  add column intake_signed_at timestamptz;

/** Las fotos solo pueden apuntar a archivos de la carpeta del propio negocio y de la orden. */
alter table public.repair_photos
  add constraint repair_photos_path_scope
  check (storage_path like tenant_id::text || '/repairs/' || repair_order_id::text || '/%');

/**
 * Registra la firma del cliente sobre las condiciones de recepción.
 * La imagen ya fue subida a Storage (las políticas del bucket validan el
 * negocio); acá se valida que la ruta pertenezca a esta orden.
 */
create or replace function public.set_repair_signature(p_order uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_o public.repair_orders%rowtype;
begin
  select * into v_o from public.repair_orders where id = p_order for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_o.tenant_id, 'repairs:write');
  if v_o.status in ('delivered', 'canceled') then raise exception 'repair_locked'; end if;
  if p_path is null or p_path not like v_o.tenant_id::text || '/repairs/' || p_order::text || '/signature-%.png' then
    raise exception 'invalid_reference';
  end if;
  update public.repair_orders
     set intake_signature_path = p_path, intake_signed_at = now(), customer_accepted_at = coalesce(customer_accepted_at, now())
   where id = p_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stock bajo (columna calculada para filtrar: PostgREST no compara dos columnas)
-- ---------------------------------------------------------------------------
alter table public.products
  add column low_stock boolean generated always as (min_stock > 0 and stock <= min_stock) stored;

-- ---------------------------------------------------------------------------
-- Búsquedas (SECURITY INVOKER: corren con el RLS del usuario)
-- ---------------------------------------------------------------------------

/** Clientes por nombre, teléfono (en cualquier formato) o correo, con total para paginar. */
create or replace function public.search_customers(
  p_tenant uuid, p_query text default null, p_segment text default null, p_archived boolean default false,
  p_limit integer default 25, p_offset integer default 0
)
returns table (
  id uuid, full_name text, phone text, email text, segment text, contact_preference text, marketing_consent boolean,
  tags text[], archived_at timestamptz, created_at timestamptz, repairs_count bigint, last_repair_at timestamptz, total_count bigint
)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select nullif(public.search_text(trim(coalesce(p_query, ''))), '') as text,
           nullif(regexp_replace(coalesce(p_query, ''), '\D', '', 'g'), '') as digits
  ), base as (
    select c.* from public.customers c, q
    where c.tenant_id = p_tenant
      and (case when p_archived then c.archived_at is not null else c.archived_at is null end)
      and (p_segment is null or c.segment = p_segment)
      and (q.text is null
           or c.search like '%' || q.text || '%'
           or (char_length(q.digits) >= 4 and c.phone_normalized like '%' || coalesce(public.normalize_phone(q.digits), q.digits) || '%'))
  )
  select b.id, b.full_name, b.phone, b.email, b.segment, b.contact_preference, b.marketing_consent, b.tags, b.archived_at, b.created_at,
         (select count(*) from public.repair_orders o where o.customer_id = b.id),
         (select max(o.received_at) from public.repair_orders o where o.customer_id = b.id),
         count(*) over ()
  from base b
  order by b.full_name
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

/** Órdenes por número, cliente, teléfono, equipo o IMEI. p_status 'open' = no cerradas; 'overdue' = vencidas sin estar listas. */
create or replace function public.search_repair_orders(
  p_tenant uuid, p_query text default null, p_status text default null, p_technician uuid default null,
  p_limit integer default 25, p_offset integer default 0
)
returns table (
  id uuid, order_number text, status text, received_at timestamptz, estimated_delivery_at timestamptz, delivered_at timestamptz,
  reported_issue text, quoted_price numeric, final_price numeric, amount_paid numeric, technician_id uuid,
  customer_id uuid, customer_name text, customer_phone text, device_brand text, device_model text, total_count bigint
)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select nullif(public.search_text(trim(coalesce(p_query, ''))), '') as text,
           nullif(regexp_replace(coalesce(p_query, ''), '\D', '', 'g'), '') as digits
  )
  select o.id, o.order_number, o.status, o.received_at, o.estimated_delivery_at, o.delivered_at, o.reported_issue,
         o.quoted_price, o.final_price, o.amount_paid, o.technician_id,
         c.id, c.full_name, c.phone, d.brand, d.model, count(*) over ()
  from public.repair_orders o
  join public.customers c on c.id = o.customer_id
  join public.devices d on d.id = o.device_id
  cross join q
  where o.tenant_id = p_tenant
    and (p_status is null
         or (p_status = 'open' and o.status not in ('delivered', 'canceled'))
         or (p_status = 'overdue' and o.status not in ('ready', 'delivered', 'canceled') and o.estimated_delivery_at < now())
         or o.status = p_status)
    and (p_technician is null or o.technician_id = p_technician)
    and (q.text is null
         or public.search_text(o.order_number) like '%' || q.text || '%'
         or c.search like '%' || q.text || '%'
         or public.search_text(d.brand || ' ' || d.model) like '%' || q.text || '%'
         or (char_length(q.digits) >= 4 and (
              c.phone_normalized like '%' || coalesce(public.normalize_phone(q.digits), q.digits) || '%'
              or d.imei like '%' || q.digits || '%')))
  order by o.received_at desc
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

-- ---------------------------------------------------------------------------
-- Política de garantía por defecto (una sola por negocio: índice único parcial)
-- ---------------------------------------------------------------------------
create or replace function public.set_default_warranty_policy(p_policy uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.warranty_policies where id = p_policy and is_active;
  if v_tenant is null then raise exception 'not_found'; end if;
  perform public.assert_can(v_tenant, 'settings:manage');
  update public.warranty_policies set is_default = false where tenant_id = v_tenant and is_default and id <> p_policy;
  update public.warranty_policies set is_default = true where id = p_policy;
end;
$$;

-- ---------------------------------------------------------------------------
-- Panel principal
-- Las cifras de dinero solo se devuelven a quien tiene 'finance:read'.
-- Los días y meses se calculan en la zona horaria del negocio.
-- ---------------------------------------------------------------------------
create or replace function public.dashboard_summary(p_tenant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_today timestamptz;
  v_month timestamptz;
  v_result jsonb;
  v_finance jsonb := null;
begin
  if not public.has_permission(p_tenant, 'dashboard:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  select timezone into v_tz from public.tenants where id = p_tenant;
  v_today := date_trunc('day', now() at time zone v_tz) at time zone v_tz;
  v_month := date_trunc('month', now() at time zone v_tz) at time zone v_tz;

  select jsonb_build_object(
    'open', count(*) filter (where status not in ('delivered', 'canceled')),
    'by_status', coalesce((
      select jsonb_object_agg(status, n) from (
        select status, count(*) n from public.repair_orders
        where tenant_id = p_tenant and status not in ('delivered', 'canceled') group by status
      ) s), '{}'::jsonb),
    'ready', count(*) filter (where status = 'ready'),
    'overdue', count(*) filter (where status not in ('ready', 'delivered', 'canceled') and estimated_delivery_at < now()),
    'received_today', count(*) filter (where received_at >= v_today),
    'delivered_today', count(*) filter (where delivered_at >= v_today),
    'received_month', count(*) filter (where received_at >= v_month),
    'delivered_month', count(*) filter (where delivered_at >= v_month)
  ) into v_result
  from public.repair_orders where tenant_id = p_tenant;

  v_result := v_result || jsonb_build_object(
    'low_stock', (select count(*) from public.products where tenant_id = p_tenant and is_active and low_stock),
    'warranties_expiring', (select count(*) from public.warranties where tenant_id = p_tenant and status <> 'voided'
                              and ends_at between now() and now() + interval '7 days'),
    'open_claims', (select count(*) from public.warranty_claims where tenant_id = p_tenant and status = 'open'),
    'customers', (select count(*) from public.customers where tenant_id = p_tenant and archived_at is null),
    'new_customers_month', (select count(*) from public.customers where tenant_id = p_tenant and created_at >= v_month)
  );

  if public.has_permission(p_tenant, 'finance:read') then
    v_finance := public.finance_summary(p_tenant, v_month, now()) || jsonb_build_object(
      'collected_today', (select coalesce(sum(amount), 0) from public.payments
                          where tenant_id = p_tenant and voided_at is null and paid_at >= v_today)
    );
  end if;

  return v_result || jsonb_build_object('finance', v_finance, 'timezone', v_tz, 'month_start', v_month);
end;
$$;

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------
revoke all on function
  public.set_default_warranty_policy(uuid),
  public.set_repair_signature(uuid, text),
  public.search_customers(uuid, text, text, boolean, integer, integer),
  public.search_repair_orders(uuid, text, text, uuid, integer, integer),
  public.dashboard_summary(uuid)
from public, anon, authenticated;

grant execute on function
  public.set_default_warranty_policy(uuid),
  public.set_repair_signature(uuid, text),
  public.search_customers(uuid, text, text, boolean, integer, integer),
  public.search_repair_orders(uuid, text, text, uuid, integer, integer),
  public.dashboard_summary(uuid)
to authenticated;

-- ═══ 20261217000006_phase3_finance.sql ═══
-- ═══════════════════════════════════════════════════════════════════════════
-- NEXUS REPAIR — Fase 3: soporte de las pantallas de finanzas
--   * Anulación de egresos por función (igual que los pagos), sin poder
--     tocar una caja ya cerrada ni cambiar la fecha de anulación.
--   * Las ventas cobradas en una caja cerrada no se anulan.
--   * Anulación de compras: devuelve el stock, corrige el costo promedio y
--     anula el egreso asociado.
--   * Movimientos de una caja (cobros y egresos) para quien la opera.
--   * Reportes: serie por día/semana/mes y desgloses por medio de pago,
--     categoría de gasto, tipo de servicio y productos.
-- Todos los montos respetan las reglas de docs/ARQUITECTURA.md §4.
-- ═══════════════════════════════════════════════════════════════════════════

-- ---------------------------------------------------------------------------
-- Egresos: fecha razonable y anulación solo por función
-- ---------------------------------------------------------------------------
create or replace function public.expenses_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.tenant_id <> old.tenant_id then raise exception 'tenant_immutable'; end if;
    if old.voided_at is not null then raise exception 'record_voided'; end if;
    if new.voided_at is not null then
      if char_length(trim(coalesce(new.void_reason, ''))) < 3 then raise exception 'reason_required'; end if;
      if old.cash_register_id is not null
         and exists (select 1 from public.cash_registers where id = old.cash_register_id and closed_at is not null) then
        raise exception 'cash_register_closed';
      end if;
      new.voided_at := now();
      new.voided_by := auth.uid();
    end if;
    return new;
  end if;
  if not exists (select 1 from public.payment_methods m where m.id = new.method_id and m.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.supplier_id is not null and not exists (select 1 from public.suppliers s where s.id = new.supplier_id and s.tenant_id = new.tenant_id) then
    raise exception 'invalid_reference';
  end if;
  if new.spent_at > now() + interval '1 day' then raise exception 'invalid_date'; end if;
  new.created_by := coalesce(new.created_by, auth.uid());
  new.voided_at := null;
  new.voided_by := null;
  new.void_reason := null;
  if (select kind from public.payment_methods where id = new.method_id) = 'cash' then
    new.cash_register_id := (select id from public.cash_registers where tenant_id = new.tenant_id and closed_at is null);
  else
    new.cash_register_id := null;
  end if;
  return new;
end;
$$;

drop policy expenses_update on public.expenses;
revoke update on public.expenses from authenticated;

create or replace function public.void_expense(p_expense uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_e public.expenses%rowtype;
begin
  select * into v_e from public.expenses where id = p_expense for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_e.tenant_id, 'expenses:write');
  if v_e.voided_at is not null then raise exception 'record_voided'; end if;
  if v_e.purchase_id is not null then raise exception 'void_purchase_instead'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  update public.expenses set voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p_expense;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ventas: no se anula una venta cobrada en efectivo en una caja ya cerrada
-- ---------------------------------------------------------------------------
create or replace function public.void_sale(p_sale uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_s public.sales%rowtype;
  v_item public.sale_items%rowtype;
begin
  select * into v_s from public.sales where id = p_sale for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_s.tenant_id, 'payments:void');
  if v_s.status = 'voided' then raise exception 'record_voided'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  if exists (select 1 from public.payments p join public.cash_registers r on r.id = p.cash_register_id
             where p.sale_id = p_sale and p.voided_at is null and r.closed_at is not null) then
    raise exception 'cash_register_closed';
  end if;
  for v_item in select * from public.sale_items where sale_id = p_sale and product_id is not null loop
    perform public.apply_stock_movement(v_item.product_id, 'sale_return', v_item.quantity, v_item.unit_cost, 'sale', p_sale, 'Anulación ' || v_s.number);
  end loop;
  update public.payments set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300)
  where sale_id = p_sale and voided_at is null;
  update public.sales set status = 'voided', voided_at = now(), void_reason = left(trim(p_reason), 300) where id = p_sale;
end;
$$;

-- ---------------------------------------------------------------------------
-- Compras: anulación
-- ---------------------------------------------------------------------------
alter table public.purchases
  add column status text not null default 'completed' check (status in ('completed', 'voided')),
  add column voided_at timestamptz,
  add column voided_by uuid references auth.users (id) on delete set null,
  add column void_reason text check (char_length(void_reason) <= 300);

alter table public.stock_movements drop constraint stock_movements_kind_check;
alter table public.stock_movements add constraint stock_movements_kind_check
  check (kind in ('initial', 'purchase', 'purchase_return', 'sale', 'sale_return', 'repair_use', 'repair_return', 'adjustment'));

/**
 * Anula una compra cargada por error: retira del stock lo que ingresó (falla
 * si ya se usó), revierte su efecto en el costo promedio y anula el egreso.
 */
create or replace function public.void_purchase(p_purchase uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_pu public.purchases%rowtype;
  v_item public.purchase_items%rowtype;
  v_p public.products%rowtype;
  v_expense public.expenses%rowtype;
begin
  select * into v_pu from public.purchases where id = p_purchase for update;
  if not found then raise exception 'not_found'; end if;
  perform public.assert_can(v_pu.tenant_id, 'inventory:write');
  if v_pu.status = 'voided' then raise exception 'record_voided'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;

  select * into v_expense from public.expenses where purchase_id = p_purchase and voided_at is null;
  if found then
    perform public.assert_can(v_pu.tenant_id, 'expenses:write');
    if v_expense.cash_register_id is not null
       and exists (select 1 from public.cash_registers where id = v_expense.cash_register_id and closed_at is not null) then
      raise exception 'cash_register_closed';
    end if;
  end if;

  for v_item in select * from public.purchase_items where purchase_id = p_purchase loop
    select * into v_p from public.products where id = v_item.product_id for update;
    if v_p.stock < v_item.quantity then raise exception 'insufficient_stock'; end if;
    if v_p.stock - v_item.quantity > 0 then
      update public.products
         set avg_cost = greatest(round((v_p.stock * v_p.avg_cost - v_item.quantity * v_item.unit_cost) / (v_p.stock - v_item.quantity), 2), 0)
       where id = v_p.id;
    end if;
    perform public.apply_stock_movement(v_item.product_id, 'purchase_return', -v_item.quantity, v_item.unit_cost,
                                        'purchase', p_purchase, 'Anulación ' || v_pu.number);
  end loop;

  if v_expense.id is not null then
    update public.expenses set voided_at = now(), void_reason = left('Compra anulada: ' || trim(p_reason), 300) where id = v_expense.id;
  end if;
  update public.purchases set status = 'voided', voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(p_reason), 300)
   where id = p_purchase;
end;
$$;

-- ---------------------------------------------------------------------------
-- Caja: movimientos (cobros y egresos), visibles para quien la opera
-- ---------------------------------------------------------------------------
create or replace function public.cash_register_movements(p_register uuid)
returns table (
  id uuid, kind text, occurred_at timestamptz, amount numeric, description text,
  repair_order_id uuid, order_number text, sale_id uuid, sale_number text, voided_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.cash_registers where cash_registers.id = p_register;
  if v_tenant is null then raise exception 'not_found'; end if;
  if not (public.has_permission(v_tenant, 'cash:operate') or public.has_permission(v_tenant, 'finance:read')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select p.id, 'income'::text, p.paid_at, p.amount,
           coalesce(nullif(p.reference, ''), case when p.sale_id is not null then 'Venta' else 'Cobro de reparación' end),
           p.repair_order_id, o.order_number, p.sale_id, s.number, p.voided_at
      from public.payments p
      left join public.repair_orders o on o.id = p.repair_order_id
      left join public.sales s on s.id = p.sale_id
     where p.cash_register_id = p_register
    union all
    select e.id, 'expense'::text, e.created_at, e.amount, e.description, null, null, null, null, e.voided_at
      from public.expenses e
     where e.cash_register_id = p_register
    order by 3 desc;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reportes
-- ---------------------------------------------------------------------------

/**
 * Serie temporal del período [p_from, p_to) agrupada por día, semana o mes
 * en la zona horaria del negocio. Incluye los intervalos sin movimiento.
 */
create or replace function public.finance_series(p_tenant uuid, p_from timestamptz, p_to timestamptz, p_bucket text default 'day')
returns table (bucket date, revenue numeric, materials numeric, expenses numeric, profit numeric, collected numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_unit text := case p_bucket when 'month' then 'month' when 'week' then 'week' else 'day' end;
begin
  if not public.has_permission(p_tenant, 'finance:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '3700 days' then raise exception 'invalid_range'; end if;
  if v_unit = 'day' and p_to - p_from > interval '400 days' then raise exception 'invalid_range'; end if;
  select timezone into v_tz from public.tenants where id = p_tenant;

  return query
  with buckets as (
    select generate_series(
             date_trunc(v_unit, p_from at time zone v_tz),
             date_trunc(v_unit, (p_to - interval '1 microsecond') at time zone v_tz),
             ('1 ' || v_unit)::interval)::date as b
  ),
  rev as (
    select date_trunc(v_unit, delivered_at at time zone v_tz)::date b, sum(final_price) amount, sum(parts_cost) cost
      from public.repair_orders
     where tenant_id = p_tenant and status = 'delivered' and delivered_at >= p_from and delivered_at < p_to
     group by 1
    union all
    select date_trunc(v_unit, sold_at at time zone v_tz)::date, sum(total), sum(cost_total)
      from public.sales
     where tenant_id = p_tenant and status = 'completed' and sold_at >= p_from and sold_at < p_to
     group by 1
  ),
  exp as (
    select date_trunc(v_unit, spent_at at time zone v_tz)::date b, sum(amount) amount
      from public.expenses
     where tenant_id = p_tenant and voided_at is null and scope = 'business' and category <> 'parts_purchase'
       and spent_at >= p_from and spent_at < p_to
     group by 1
  ),
  col as (
    select date_trunc(v_unit, paid_at at time zone v_tz)::date b, sum(amount) amount
      from public.payments
     where tenant_id = p_tenant and voided_at is null and paid_at >= p_from and paid_at < p_to
     group by 1
  )
  select bk.b,
         coalesce((select sum(r.amount) from rev r where r.b = bk.b), 0),
         coalesce((select sum(r.cost) from rev r where r.b = bk.b), 0),
         coalesce((select e.amount from exp e where e.b = bk.b), 0),
         coalesce((select sum(r.amount) - sum(r.cost) from rev r where r.b = bk.b), 0) - coalesce((select e.amount from exp e where e.b = bk.b), 0),
         coalesce((select c.amount from col c where c.b = bk.b), 0)
    from buckets bk
   order by bk.b;
end;
$$;

/** Desgloses del período: cobros por medio, gastos por categoría, rentabilidad por servicio y productos. */
create or replace function public.finance_breakdown(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_permission(p_tenant, 'finance:read') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_to <= p_from or p_to - p_from > interval '3700 days' then raise exception 'invalid_range'; end if;

  return jsonb_build_object(
    'collected_by_method', coalesce((
      select jsonb_agg(x order by x.amount desc) from (
        select m.name, m.kind, sum(p.amount) amount, count(*) payments
          from public.payments p join public.payment_methods m on m.id = p.method_id
         where p.tenant_id = p_tenant and p.voided_at is null and p.paid_at >= p_from and p.paid_at < p_to
         group by m.name, m.kind) x), '[]'::jsonb),
    'expenses_by_category', coalesce((
      select jsonb_agg(x order by x.amount desc) from (
        select category, scope, sum(amount) amount, count(*) entries
          from public.expenses
         where tenant_id = p_tenant and voided_at is null and spent_at >= p_from and spent_at < p_to
         group by category, scope) x), '[]'::jsonb),
    'by_service', coalesce((
      select jsonb_agg(x order by x.profit desc) from (
        select coalesce(nullif(trim(service_type), ''), 'Sin tipo') service_type, count(*) orders,
               sum(final_price) revenue, sum(parts_cost) materials, sum(final_price) - sum(parts_cost) profit
          from public.repair_orders
         where tenant_id = p_tenant and status = 'delivered' and delivered_at >= p_from and delivered_at < p_to
         group by 1) x), '[]'::jsonb),
    'top_products', coalesce((
      select jsonb_agg(x order by x.quantity desc) from (
        select pr.name, sum(u.quantity) quantity, sum(u.revenue) revenue, sum(u.cost) cost
          from (
            select si.product_id, si.quantity, si.quantity * si.unit_price revenue, si.quantity * si.unit_cost cost
              from public.sale_items si join public.sales s on s.id = si.sale_id
             where s.tenant_id = p_tenant and s.status = 'completed' and s.sold_at >= p_from and s.sold_at < p_to
               and si.product_id is not null
            union all
            select rp.product_id, rp.quantity, rp.quantity * rp.unit_price, rp.quantity * rp.unit_cost
              from public.repair_parts rp join public.repair_orders o on o.id = rp.repair_order_id
             where o.tenant_id = p_tenant and o.status = 'delivered' and o.delivered_at >= p_from and o.delivered_at < p_to
               and rp.reverted_at is null and rp.product_id is not null
          ) u join public.products pr on pr.id = u.product_id
         group by pr.name
         order by 2 desc
         limit 10) x), '[]'::jsonb)
  );
end;
$$;

/**
 * Totales de cobros (no anulados) por medio de pago en [p_from, p_to).
 * SECURITY INVOKER: solo suma lo que el usuario puede ver por RLS
 * (quien registra pagos o tiene finanzas).
 */
create or replace function public.payments_totals(p_tenant uuid, p_from timestamptz, p_to timestamptz)
returns table (method_id uuid, method_name text, kind text, amount numeric, payments bigint)
language sql stable security invoker set search_path = '' as $$
  select m.id, m.name, m.kind, coalesce(sum(p.amount), 0), count(p.id)
    from public.payments p join public.payment_methods m on m.id = p.method_id
   where p.tenant_id = p_tenant and p.voided_at is null and p.paid_at >= p_from and p.paid_at < p_to
   group by m.id, m.name, m.kind, m.sort_order
   order by m.sort_order;
$$;

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------
revoke all on function
  public.void_expense(uuid, text), public.void_purchase(uuid, text), public.cash_register_movements(uuid),
  public.finance_series(uuid, timestamptz, timestamptz, text), public.finance_breakdown(uuid, timestamptz, timestamptz),
  public.payments_totals(uuid, timestamptz, timestamptz)
from public, anon, authenticated;

grant execute on function
  public.void_expense(uuid, text), public.void_purchase(uuid, text), public.cash_register_movements(uuid),
  public.finance_series(uuid, timestamptz, timestamptz, text), public.finance_breakdown(uuid, timestamptz, timestamptz),
  public.payments_totals(uuid, timestamptz, timestamptz)
to authenticated;

create trigger purchases_audit after insert or update on public.purchases for each row execute function public.audit_row();

-- ═══ 20261218000007_phase4_automations.sql ═══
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
