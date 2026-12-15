-- =============================================================================
-- BARBER OS — 0001 Núcleo: tenants, perfiles, roles, permisos, membresías,
-- invitaciones, super admins, auditoría y notificaciones.
-- =============================================================================
-- Modelo de seguridad
--   * Cada barbería es un tenant. Toda fila de negocio lleva tenant_id.
--   * RLS habilitada en TODAS las tablas de public (ver 0004_rls.sql).
--   * La matriz de permisos es un dato (role_permissions), no código.
--   * Helpers SECURITY DEFINER con search_path vacío (evitan recursión de RLS).
--   * Super Admin (platform_admins) NO es miembro de los tenants.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

create type public.tenant_role as enum ('owner', 'manager', 'receptionist', 'barber');

-- ---------------------------------------------------------------------------
-- Utilidades genéricas
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Ninguna fila puede cambiar de barbería.
create or replace function public.forbid_tenant_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.tenant_id is distinct from old.tenant_id then
    raise exception 'tenant_id_immutable' using errcode = '42501';
  end if;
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
  phone       text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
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
-- Tenants (barberías)
-- ---------------------------------------------------------------------------
create table public.tenants (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$'),
  phone       text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email       text check (char_length(email) <= 160),
  address     text check (char_length(address) <= 200),
  city        text check (char_length(city) <= 80),
  logo_path   text check (char_length(logo_path) <= 300),
  timezone    text not null default 'America/Argentina/Buenos_Aires' check (char_length(timezone) <= 60),
  currency    text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  booking_settings jsonb not null default '{}'::jsonb,
  is_demo     boolean not null default false,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger tenants_updated_at before update on public.tenants
  for each row execute function public.set_updated_at();

-- Columnas que el owner no puede alterar desde la aplicación.
create or replace function public.tenants_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.is_demo := old.is_demo;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  -- La zona horaria debe existir en Postgres.
  perform now() at time zone new.timezone;
  return new;
end;
$$;

create trigger tenants_guard before update on public.tenants
  for each row execute function public.tenants_guard();

-- ---------------------------------------------------------------------------
-- Roles y permisos (catálogo + matriz como datos)
-- ---------------------------------------------------------------------------
create table public.roles (
  code        public.tenant_role primary key,
  name        text not null,
  description text not null,
  rank        smallint not null unique
);

insert into public.roles (code, name, description, rank) values
  ('owner',        'Dueño',         'Control total de la barbería, incluida la suscripción.', 40),
  ('manager',      'Encargado',     'Opera la barbería completa: agenda, equipo, finanzas y configuración.', 30),
  ('receptionist', 'Recepción',     'Agenda de todo el equipo, clientes y cobros en mostrador.', 20),
  ('barber',       'Barbero',       'Su agenda, sus clientes y sus métricas.', 10);

create table public.permissions (
  code        text primary key check (code ~ '^[a-z_]+:[a-z_]+$'),
  description text not null
);

insert into public.permissions (code, description) values
  ('tenant:update',         'Editar los datos de la barbería'),
  ('members:manage',        'Invitar, cambiar el rol y quitar miembros del equipo'),
  ('billing:view',          'Ver el estado de la suscripción'),
  ('billing:manage',        'Cambiar de plan y gestionar el pago de la suscripción'),
  ('audit:view',            'Consultar la auditoría'),
  ('dashboard:view',        'Ver el panel'),
  ('finance:view',          'Ver facturación, cobros y reportes de toda la barbería'),
  ('payments:create',       'Registrar cobros'),
  ('services:manage',       'Crear y editar servicios y precios'),
  ('employees:manage',      'Crear y editar el equipo, comisiones y servicios habilitados'),
  ('schedule:manage',       'Configurar horarios y descansos'),
  ('appointments:view_all', 'Ver la agenda de todo el equipo'),
  ('appointments:view_own', 'Ver la agenda propia'),
  ('appointments:manage_all','Crear, mover y cancelar turnos de todo el equipo'),
  ('appointments:manage_own','Crear, mover y cancelar turnos propios'),
  ('customers:view',        'Ver todos los clientes'),
  ('customers:view_own',    'Ver los clientes que atendió o tiene agendados'),
  ('customers:manage',      'Crear y editar clientes'),
  ('customers:export',      'Exportar la base de clientes');

create table public.role_permissions (
  role        public.tenant_role not null references public.roles (code),
  permission  text not null references public.permissions (code),
  primary key (role, permission)
);

-- owner: todo
insert into public.role_permissions (role, permission)
select 'owner', code from public.permissions;

-- manager: todo menos la suscripción
insert into public.role_permissions (role, permission)
select 'manager', code from public.permissions where code <> 'billing:manage';

insert into public.role_permissions (role, permission) values
  ('receptionist', 'dashboard:view'),
  ('receptionist', 'payments:create'),
  ('receptionist', 'appointments:view_all'),
  ('receptionist', 'appointments:manage_all'),
  ('receptionist', 'customers:view'),
  ('receptionist', 'customers:manage'),
  ('barber', 'dashboard:view'),
  ('barber', 'payments:create'),
  ('barber', 'appointments:view_own'),
  ('barber', 'appointments:manage_own'),
  ('barber', 'customers:view_own');

-- ---------------------------------------------------------------------------
-- Membresías
-- ---------------------------------------------------------------------------
create table public.memberships (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.tenant_role not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (tenant_id, user_id)
);

create index memberships_user_idx on public.memberships (user_id);

create trigger memberships_updated_at before update on public.memberships
  for each row execute function public.set_updated_at();
create trigger memberships_tenant_immutable before update on public.memberships
  for each row execute function public.forbid_tenant_change();

-- Una barbería nunca queda sin dueño.
create or replace function public.memberships_protect_owner()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if not exists (
      select 1 from public.memberships
      where tenant_id = old.tenant_id and role = 'owner' and id <> old.id
    ) and exists (select 1 from public.tenants where id = old.tenant_id) then
      raise exception 'last_owner' using errcode = 'P0001';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_protect_owner before update or delete on public.memberships
  for each row execute function public.memberships_protect_owner();

-- ---------------------------------------------------------------------------
-- Super Admins de la plataforma (solo se cargan por SQL / service_role)
-- ---------------------------------------------------------------------------
create table public.platform_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Helpers de autorización (usados por las políticas RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_member(p_tenant uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_permission(p_tenant uuid, p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships m
    join public.role_permissions rp on rp.role = m.role
    where m.tenant_id = p_tenant
      and m.user_id = (select auth.uid())
      and rp.permission = p_permission
  );
$$;

create or replace function public.current_role_in(p_tenant uuid)
returns public.tenant_role language sql stable security definer set search_path = '' as $$
  select m.role from public.memberships m
  where m.tenant_id = p_tenant and m.user_id = (select auth.uid());
$$;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins where user_id = (select auth.uid()));
$$;

create or replace function public.role_rank(p_role public.tenant_role)
returns smallint language sql stable security definer set search_path = '' as $$
  select rank from public.roles where code = p_role;
$$;

-- ---------------------------------------------------------------------------
-- Invitaciones (enlace con token aleatorio; se guarda solo el hash)
-- ---------------------------------------------------------------------------
create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  email       text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 160),
  role        public.tenant_role not null,
  token_hash  bytea not null unique,
  expires_at  timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create index invitations_tenant_idx on public.invitations (tenant_id, created_at desc);

-- Gestión de miembros: solo se asignan/modifican roles por debajo del propio
-- (el owner puede todo, incluso designar otros owners).
create or replace function public.assert_can_manage_role(p_tenant uuid, p_role public.tenant_role)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_mine public.tenant_role := public.current_role_in(p_tenant);
begin
  if v_mine is null or not public.has_permission(p_tenant, 'members:manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_mine <> 'owner' and public.role_rank(p_role) >= public.role_rank(v_mine) then
    raise exception 'role_above_own' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.create_invitation(p_tenant uuid, p_email text, p_role public.tenant_role)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform public.assert_can_manage_role(p_tenant, p_role);
  if exists (
    select 1 from public.memberships m join auth.users u on u.id = m.user_id
    where m.tenant_id = p_tenant and lower(u.email) = lower(trim(p_email))
  ) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;
  insert into public.invitations (tenant_id, email, role, token_hash, created_by)
  values (p_tenant, lower(trim(p_email)), p_role, extensions.digest(v_token, 'sha256'), (select auth.uid()));
  return v_token;
end;
$$;

create or replace function public.invitation_preview(p_token text)
returns table (tenant_name text, role public.tenant_role, email text, expired boolean, accepted boolean)
language sql stable security definer set search_path = '' as $$
  select t.name, i.role, i.email, i.expires_at < now(), i.accepted_at is not null
  from public.invitations i join public.tenants t on t.id = i.tenant_id
  where i.token_hash = extensions.digest(p_token, 'sha256')
    and (select auth.uid()) is not null;
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.invitations%rowtype;
  v_email text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_inv from public.invitations
   where token_hash = extensions.digest(p_token, 'sha256')
   for update;
  if not found or v_inv.accepted_at is not null or v_inv.expires_at < now() then
    raise exception 'invitation_invalid' using errcode = 'P0001';
  end if;
  select lower(email) into v_email from auth.users where id = v_uid;
  if v_email is distinct from v_inv.email then
    raise exception 'invitation_email_mismatch' using errcode = 'P0001';
  end if;
  insert into public.memberships (tenant_id, user_id, role)
  values (v_inv.tenant_id, v_uid, v_inv.role)
  on conflict (tenant_id, user_id) do nothing;
  update public.invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;
  return v_inv.tenant_id;
end;
$$;

create or replace function public.revoke_invitation(p_invitation uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
begin
  select tenant_id into v_tenant from public.invitations where id = p_invitation and accepted_at is null;
  if v_tenant is null or not public.has_permission(v_tenant, 'members:manage') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.invitations where id = p_invitation;
end;
$$;

create or replace function public.set_member_role(p_membership uuid, p_role public.tenant_role)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships where id = p_membership;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_m.user_id = (select auth.uid()) then raise exception 'cannot_change_self' using errcode = 'P0001'; end if;
  perform public.assert_can_manage_role(v_m.tenant_id, v_m.role);  -- puede tocar a esa persona
  perform public.assert_can_manage_role(v_m.tenant_id, p_role);    -- y asignar ese rol
  update public.memberships set role = p_role where id = p_membership;
end;
$$;

create or replace function public.remove_member(p_membership uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships where id = p_membership;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_m.user_id <> (select auth.uid()) then
    perform public.assert_can_manage_role(v_m.tenant_id, v_m.role);
  end if;
  delete from public.memberships where id = p_membership;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auditoría (inmutable; escrita por triggers SECURITY DEFINER)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  tenant_id   uuid,
  actor_id    uuid,
  action      text not null check (char_length(action) <= 60),
  entity      text not null check (char_length(entity) <= 60),
  entity_id   uuid,
  before      jsonb,
  after       jsonb,
  created_at  timestamptz not null default now()
);

create index audit_logs_tenant_idx on public.audit_logs (tenant_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id);

create or replace function public.audit_logs_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_immutable' using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

-- Trigger genérico. Registra solo cambios reales (ignora updated_at).
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
  v_tenant uuid;
begin
  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return new;
  end if;
  v_tenant := case when tg_table_name = 'tenants' then (v_row ->> 'id')::uuid
                   else (v_row ->> 'tenant_id')::uuid end;
  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, before, after)
  values (v_tenant, (select auth.uid()), lower(tg_op), tg_table_name,
          nullif(v_row ->> 'id', '')::uuid, v_old, v_new);
  return coalesce(new, old);
end;
$$;

-- Acciones administrativas o sensibles sin fila asociada.
create or replace function public.log_action(p_tenant uuid, p_action text, p_entity text, p_entity_id uuid, p_details jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_tenant is not null and not public.is_member(p_tenant) and not public.is_platform_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.audit_logs (tenant_id, actor_id, action, entity, entity_id, after)
  values (p_tenant, (select auth.uid()), left(p_action, 60), left(p_entity, 60), p_entity_id, p_details);
end;
$$;

-- ---------------------------------------------------------------------------
-- Notificaciones internas
-- ---------------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (char_length(kind) <= 40),
  title       text not null check (char_length(title) <= 140),
  body        text check (char_length(body) <= 1000),
  link        text check (char_length(link) <= 300 and link like '/%'),
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc) where read_at is null;

-- Solo se puede marcar como leída.
create or replace function public.notifications_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (to_jsonb(new) - 'read_at') <> (to_jsonb(old) - 'read_at') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger notifications_guard before update on public.notifications
  for each row execute function public.notifications_guard();
