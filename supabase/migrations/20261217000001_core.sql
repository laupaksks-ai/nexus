-- =============================================================================
-- KIOSKO NEXUS — 0001 Núcleo: perfiles, comercios (empresas), membresías,
-- roles, permisos configurables, invitaciones, contadores y auditoría.
-- =============================================================================
-- Modelo de seguridad (SaaS multiempresa)
--   * Cada fila de negocio lleva org_id (el comercio). RLS en todas las tablas.
--   * Roles: admin (Administrador), manager (Encargado), employee (Empleado).
--   * Los permisos de cada rol son configurables por comercio (role_permissions).
--     El Administrador siempre tiene todos los permisos.
--   * Las operaciones críticas (ventas, stock, caja, finanzas) NO se escriben
--     directamente en las tablas: pasan por funciones transaccionales
--     SECURITY DEFINER que validan permisos y mantienen la consistencia.
-- =============================================================================

create extension if not exists pgcrypto;

create type public.app_role as enum ('admin', 'manager', 'employee');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Perfiles (1:1 con auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text check (char_length(full_name) <= 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, nullif(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Comercios (organizaciones / empresas del SaaS)
-- ---------------------------------------------------------------------------
create table public.organizations (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (char_length(name) between 2 and 80),
  slug                  text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$'),
  legal_name            text check (char_length(legal_name) <= 120),
  tax_id                text check (char_length(tax_id) <= 20),          -- CUIT (dato informativo)
  address               text check (char_length(address) <= 200),
  phone                 text check (char_length(phone) <= 40),
  timezone              text not null default 'America/Argentina/Cordoba',
  currency              text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  receipt_footer        text check (char_length(receipt_footer) <= 300),
  -- Reglas de negocio configurables
  allow_negative_stock  boolean not null default false,
  expiry_warning_days   integer not null default 15 check (expiry_warning_days between 1 and 365),
  no_movement_days      integer not null default 30 check (no_movement_days between 7 and 365),
  credit_due_days       integer not null default 30 check (credit_due_days between 1 and 365),
  expense_alert_amount  numeric(14,2) check (expense_alert_amount is null or expense_alert_amount > 0),
  cash_diff_tolerance   numeric(14,2) not null default 0 check (cash_diff_tolerance >= 0),
  created_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

create table public.memberships (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.app_role not null default 'employee',
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- ---------------------------------------------------------------------------
-- Permisos configurables por rol y comercio
-- ---------------------------------------------------------------------------
-- Catálogo de permisos (fuente única; la app lo refleja en src/lib/auth/permissions.ts).
create table public.permissions (
  key          text primary key,
  label        text not null,
  module       text not null,
  sort_order   integer not null default 0
);

insert into public.permissions (key, label, module, sort_order) values
  ('dashboard:view',     'Ver el dashboard y los indicadores',            'Dashboard',     10),
  ('pos:sell',           'Registrar ventas en el punto de venta',         'Ventas',        20),
  ('pos:discount',       'Aplicar descuentos',                            'Ventas',        21),
  ('sales:view_all',     'Ver todas las ventas (no solo las propias)',    'Ventas',        22),
  ('sales:cancel',       'Anular ventas',                                 'Ventas',        23),
  ('products:view',      'Consultar productos y precios',                 'Productos',     30),
  ('products:manage',    'Crear, editar e importar productos',            'Productos',     31),
  ('products:view_cost', 'Ver costos y márgenes',                         'Productos',     32),
  ('inventory:adjust',   'Ajustar stock, registrar pérdidas e ingresos',  'Inventario',    40),
  ('cash:operate',       'Abrir, operar y cerrar la caja',                'Caja',          50),
  ('cash:history',       'Ver el historial de cierres de caja',           'Caja',          51),
  ('purchases:manage',   'Registrar compras y pagos a proveedores',       'Compras',       60),
  ('suppliers:manage',   'Administrar proveedores',                       'Compras',       61),
  ('customers:manage',   'Administrar clientes',                          'Clientes',      70),
  ('credit:sell',        'Vender fiado (cuenta corriente)',               'Clientes',      71),
  ('credit:collect',     'Cobrar fiados',                                 'Clientes',      72),
  ('finance:view',       'Ver finanzas y resultados',                     'Finanzas',      80),
  ('finance:manage',     'Registrar ingresos y egresos',                  'Finanzas',      81),
  ('stats:view',         'Ver estadísticas y analíticas',                 'Inteligencia',  90),
  ('ai:use',             'Usar NEXUS AI',                                 'Inteligencia',  91),
  ('settings:manage',    'Configurar el comercio y los medios de pago',   'Administración',100),
  ('audit:view',         'Ver la auditoría',                              'Administración',102);
-- Usuarios, roles y permisos: exclusivo del Administrador (no es delegable,
-- así nadie puede otorgarse a sí mismo más permisos).

create table public.role_permissions (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  role        public.app_role not null check (role <> 'admin'),
  permission  text not null references public.permissions (key) on delete cascade,
  primary key (org_id, role, permission)
);

-- Permisos por defecto de cada rol al crear un comercio.
create or replace function public.default_role_permissions()
returns table (role public.app_role, permission text)
language sql
immutable
set search_path = ''
as $$
  select 'manager'::public.app_role, p from unnest(array[
    'dashboard:view','pos:sell','pos:discount','sales:view_all','sales:cancel',
    'products:view','products:manage','products:view_cost','inventory:adjust',
    'cash:operate','cash:history','purchases:manage','suppliers:manage',
    'customers:manage','credit:sell','credit:collect','finance:view','stats:view','ai:use'
  ]) p
  union all
  select 'employee'::public.app_role, p from unnest(array[
    'pos:sell','products:view','cash:operate','customers:manage','credit:sell','credit:collect'
  ]) p;
$$;

-- ---------------------------------------------------------------------------
-- Contadores por comercio (números de venta, comprobantes, códigos)
-- ---------------------------------------------------------------------------
create table public.org_counters (
  org_id  uuid not null references public.organizations (id) on delete cascade,
  key     text not null,
  value   bigint not null default 0,
  primary key (org_id, key)
);

create or replace function public.next_counter(p_org uuid, p_key text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v bigint;
begin
  insert into public.org_counters (org_id, key, value) values (p_org, p_key, 1)
  on conflict (org_id, key) do update set value = public.org_counters.value + 1
  returning value into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Helpers de autorización (SECURITY DEFINER: evitan recursión de RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.active
  );
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.active and m.role = any (p_roles)
  );
$$;

-- El Administrador tiene todos los permisos; los demás roles, los configurados.
create or replace function public.has_permission(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.active
      and (
        m.role = 'admin'
        or exists (
          select 1 from public.role_permissions rp
          where rp.org_id = m.org_id and rp.role = m.role and rp.permission = p_permission
        )
      )
  );
$$;

-- Lanza 'forbidden' si el usuario no tiene el permiso (para usar en RPCs).
create or replace function public.require_permission(p_org uuid, p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.has_permission(p_org, p_permission) then
    raise exception 'forbidden: %', p_permission using errcode = '42501';
  end if;
end;
$$;

create or replace function public.shares_org_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.memberships a
    join public.memberships b on a.org_id = b.org_id
    where a.user_id = auth.uid() and b.user_id = p_user
  );
$$;

-- Fecha local del comercio (los cierres diarios y reportes usan la zona del comercio).
create or replace function public.org_local_date(p_org uuid, p_ts timestamptz)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (p_ts at time zone coalesce((select timezone from public.organizations where id = p_org), 'America/Argentina/Cordoba'))::date;
$$;

-- ---------------------------------------------------------------------------
-- Invitaciones
-- ---------------------------------------------------------------------------
create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role         public.app_role not null default 'employee',
  token        uuid not null unique default gen_random_uuid(),
  invited_by   uuid references auth.users (id) on delete set null default auth.uid(),
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  created_at   timestamptz not null default now()
);
create unique index invitations_pending_unique on public.invitations (org_id, lower(email)) where accepted_at is null;

-- Nunca dejar un comercio sin administrador activo.
create or replace function public.protect_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admins integer;
begin
  if old.role = 'admin' and old.active and (tg_op = 'DELETE' or new.role <> 'admin' or not new.active) then
    if not exists (select 1 from public.organizations where id = old.org_id) then
      return coalesce(new, old); -- el comercio se está eliminando (cascade)
    end if;
    select count(*) into v_admins from public.memberships
      where org_id = old.org_id and role = 'admin' and active and user_id <> old.user_id;
    if v_admins = 0 then
      raise exception 'last_admin' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_protect_admin before update or delete on public.memberships
  for each row execute function public.protect_last_admin();

create or replace function public.accept_invitation(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := auth.uid();
  v_email text;
  v_inv   public.invitations;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select email into v_email from auth.users where id = v_user;

  select * into v_inv from public.invitations where token = p_token for update;
  if not found or v_inv.accepted_at is not null or v_inv.expires_at < now() then
    raise exception 'invitation_invalid' using errcode = 'P0001';
  end if;
  if lower(v_inv.email) <> lower(coalesce(v_email, '')) then
    raise exception 'invitation_email_mismatch' using errcode = 'P0001';
  end if;

  insert into public.memberships (org_id, user_id, role)
  values (v_inv.org_id, v_user, v_inv.role)
  on conflict (org_id, user_id) do update set role = excluded.role, active = true;

  update public.invitations set accepted_at = now() where id = v_inv.id;
  return v_inv.org_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auditoría: quién hizo qué y cuándo
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.organizations (id) on delete cascade,
  actor_id    uuid references auth.users (id) on delete set null,
  action      text not null,               -- insert | update | delete | evento de negocio (sale.create, cash.close…)
  entity      text not null,               -- tabla o entidad
  entity_id   text,
  summary     text,
  old_data    jsonb,
  new_data    jsonb,
  created_at  timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (org_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (org_id, entity, entity_id);

create or replace function public.log_event(p_org uuid, p_action text, p_entity text, p_entity_id text, p_summary text, p_data jsonb default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, summary, new_data)
  values (p_org, auth.uid(), p_action, p_entity, p_entity_id, p_summary, p_data);
$$;

-- Trigger genérico para tablas maestras (guarda el antes y el después).
create or replace function public.audit_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_id  text;
begin
  if tg_op = 'DELETE' then
    v_org := (to_jsonb(old) ->> (case when tg_table_name = 'organizations' then 'id' else 'org_id' end))::uuid;
    v_id := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'user_id');
  else
    v_org := (to_jsonb(new) ->> (case when tg_table_name = 'organizations' then 'id' else 'org_id' end))::uuid;
    v_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'user_id');
  end if;
  if tg_op = 'DELETE' and tg_table_name = 'organizations' then
    return old; -- el comercio desaparece junto con su auditoría
  end if;
  if not exists (select 1 from public.organizations where id = v_org) then
    return coalesce(new, old);
  end if;
  insert into public.audit_logs (org_id, actor_id, action, entity, entity_id, old_data, new_data)
  values (
    v_org, auth.uid(), lower(tg_op), tg_table_name, v_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger organizations_audit after update on public.organizations
  for each row execute function public.audit_row();
create trigger memberships_audit after insert or update or delete on public.memberships
  for each row execute function public.audit_row();
create trigger role_permissions_audit after insert or delete on public.role_permissions
  for each row execute function public.audit_row();
