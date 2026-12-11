-- =============================================================================
-- VETGUARD — Núcleo: perfiles, organizaciones, membresías, roles, invitaciones
-- =============================================================================
-- Modelo de seguridad
--   * Cada fila de negocio lleva org_id (organización / dependencia).
--   * Row Level Security habilitada en todas las tablas de `public`.
--   * Los helpers de membresía son SECURITY DEFINER (evitan recursión de RLS).
--   * Roles: admin (Administrador), supervisor, inspector, viewer (Consulta).
-- =============================================================================

create extension if not exists pgcrypto;

create type public.org_role as enum ('admin', 'supervisor', 'inspector', 'viewer');

-- ---------------------------------------------------------------------------
-- updated_at genérico
-- ---------------------------------------------------------------------------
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
  professional_id text check (char_length(professional_id) <= 60), -- matrícula u otra credencial (opcional)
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
-- Organizaciones (establecimiento, dependencia, clínica, municipio…)
-- ---------------------------------------------------------------------------
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$'),
  kind        text check (char_length(kind) <= 60),
  region      text check (char_length(region) <= 120),
  timezone    text not null default 'America/Argentina/Buenos_Aires',
  is_demo     boolean not null default false,
  alerts_refreshed_at timestamptz,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

create table public.memberships (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.org_role not null default 'viewer',
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- Contadores por organización (códigos legibles: VG-0001, CASO-0001…)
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
-- Helpers de membresía (SECURITY DEFINER)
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
    where m.org_id = p_org and m.user_id = auth.uid()
  );
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.org_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.role = any (p_roles)
  );
$$;

-- Puede registrar información (todos menos Consulta).
create or replace function public.can_write(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(p_org, '{admin,supervisor,inspector}');
$$;

-- Puede gestionar/corregir (Administrador y Supervisor).
create or replace function public.can_manage(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(p_org, '{admin,supervisor}');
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

-- ---------------------------------------------------------------------------
-- Invitaciones
-- ---------------------------------------------------------------------------
create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role         public.org_role not null default 'inspector',
  token        uuid not null unique default gen_random_uuid(),
  invited_by   uuid references auth.users (id) on delete set null default auth.uid(),
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  created_at   timestamptz not null default now()
);
create unique index invitations_pending_unique on public.invitations (org_id, lower(email)) where accepted_at is null;

-- Nunca dejar una organización sin administrador.
create or replace function public.protect_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admins integer;
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    if not exists (select 1 from public.organizations where id = old.org_id) then
      return coalesce(new, old); -- la organización se está eliminando (cascade)
    end if;
    select count(*) into v_admins from public.memberships
      where org_id = old.org_id and role = 'admin' and user_id <> old.user_id;
    if v_admins = 0 then
      raise exception 'last_admin' using errcode = 'P0001',
        hint = 'La organización debe tener al menos un administrador.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_protect_admin before update or delete on public.memberships
  for each row execute function public.protect_last_admin();

-- ---------------------------------------------------------------------------
-- RPC: aceptar invitación (el email debe coincidir con el usuario autenticado)
-- ---------------------------------------------------------------------------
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
  if lower(v_inv.email) <> lower(v_email) then
    raise exception 'invitation_email_mismatch' using errcode = 'P0001';
  end if;

  update public.invitations set accepted_at = now() where id = v_inv.id;

  if not exists (select 1 from public.memberships where org_id = v_inv.org_id and user_id = v_user) then
    insert into public.memberships (org_id, user_id, role) values (v_inv.org_id, v_user, v_inv.role);
  end if;
  return v_inv.org_id;
end;
$$;

create or replace function public.get_invitation(p_token uuid)
returns table (org_name text, role public.org_role, email text, expires_at timestamptz, accepted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name, i.role, i.email, i.expires_at, i.accepted_at is not null
  from public.invitations i
  join public.organizations o on o.id = i.org_id
  where i.token = p_token
    and lower(i.email) = lower((select u.email from auth.users u where u.id = auth.uid()));
$$;
