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
