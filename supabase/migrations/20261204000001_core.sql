-- =============================================================================
-- NEXUS — Core schema: organizations, memberships, roles, plans, subscriptions
-- =============================================================================
-- Security model
--   * Every business row carries org_id.
--   * Row Level Security is enabled on every table in `public`.
--   * Membership checks use SECURITY DEFINER helpers (no RLS recursion).
--   * Plan/billing data can only be written by the service role (webhooks).
-- =============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.org_role as enum ('owner', 'admin', 'employee');
create type public.plan_tier as enum ('free', 'pro', 'business', 'enterprise');
create type public.subscription_status as enum ('active', 'pending', 'paused', 'cancelled', 'past_due');

-- ---------------------------------------------------------------------------
-- Generic updated_at trigger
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
-- Plans (configurable limits; NULL = unlimited)
-- ---------------------------------------------------------------------------
create table public.plans (
  id                      public.plan_tier primary key,
  name                    text        not null,
  description             text        not null default '',
  price_monthly_ars       numeric(14,2) not null default 0,
  max_users               integer,
  max_records             integer,
  max_ai_requests_month   integer,
  max_reports_month       integer,
  max_organizations       integer,
  features                jsonb       not null default '{}'::jsonb,
  sort_order              integer     not null default 0,
  is_public               boolean     not null default true
);

insert into public.plans (id, name, description, price_monthly_ars, max_users, max_records, max_ai_requests_month, max_reports_month, max_organizations, features, sort_order) values
  ('free',       'Free',       'Para empezar a ordenar tu negocio.',         0,      2,    500,   30,   5,    1,  '{"predictions": false, "opportunities": true,  "export": true, "audit_log": false}', 1),
  ('pro',        'Pro',        'Para negocios en crecimiento.',              29999,  5,    10000, 500,  50,   2,  '{"predictions": true,  "opportunities": true,  "export": true, "audit_log": true}',  2),
  ('business',   'Business',   'Equipos con varias áreas y más volumen.',    79999,  20,   100000, 3000, 500, 5,  '{"predictions": true,  "opportunities": true,  "export": true, "audit_log": true}',  3),
  ('enterprise', 'Enterprise', 'Límites a medida, soporte y SLA dedicados.', 0,      null, null,  null, null, null, '{"predictions": true, "opportunities": true,  "export": true, "audit_log": true, "custom": true}', 4);

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text,
  full_name   text check (char_length(full_name) <= 120),
  avatar_url  text,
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
-- Organizations & memberships
-- ---------------------------------------------------------------------------
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$'),
  currency    text not null default 'ARS' check (currency ~ '^[A-Z]{3}$'),
  industry    text check (char_length(industry) <= 80),
  timezone    text not null default 'America/Argentina/Buenos_Aires',
  is_demo     boolean not null default false,
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

create table public.memberships (
  org_id      uuid not null references public.organizations (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.org_role not null default 'employee',
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);

-- ---------------------------------------------------------------------------
-- Membership helpers (SECURITY DEFINER to avoid RLS recursion)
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

create or replace function public.org_role_of(p_org uuid)
returns public.org_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.memberships m
  where m.org_id = p_org and m.user_id = auth.uid();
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
-- Subscriptions (written only by service role / payment webhooks)
-- ---------------------------------------------------------------------------
create table public.subscriptions (
  org_id                    uuid primary key references public.organizations (id) on delete cascade,
  plan                      public.plan_tier not null default 'free' references public.plans (id),
  status                    public.subscription_status not null default 'active',
  provider                  text,
  provider_subscription_id  text unique,
  pending_plan              public.plan_tier references public.plans (id),
  current_period_end        timestamptz,
  updated_at                timestamptz not null default now()
);

create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Effective plan: paid plan only counts while active, otherwise free.
create or replace function public.org_plan(p_org uuid)
returns public.plan_tier
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case when s.status = 'active' then s.plan else 'free'::public.plan_tier end
       from public.subscriptions s where s.org_id = p_org),
    'free'::public.plan_tier
  );
$$;

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------
create table public.invitations (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role         public.org_role not null default 'employee' check (role <> 'owner'),
  token        uuid not null unique default gen_random_uuid(),
  invited_by   uuid references auth.users (id) on delete set null,
  expires_at   timestamptz not null default now() + interval '7 days',
  accepted_at  timestamptz,
  created_at   timestamptz not null default now()
);
create unique index invitations_pending_unique on public.invitations (org_id, lower(email)) where accepted_at is null;

-- ---------------------------------------------------------------------------
-- Limits
-- ---------------------------------------------------------------------------
create or replace function public.org_limit(p_org uuid, p_metric text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case p_metric
    when 'users'       then p.max_users
    when 'records'     then p.max_records
    when 'ai_requests' then p.max_ai_requests_month
    when 'reports'     then p.max_reports_month
  end
  from public.plans p
  where p.id = public.org_plan(p_org);
$$;

create or replace function public.enforce_member_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := public.org_limit(new.org_id, 'users');
  v_count integer;
begin
  if v_limit is null then
    return new;
  end if;
  select count(*) into v_count from public.memberships where org_id = new.org_id;
  if tg_table_name = 'invitations' then
    select v_count + count(*) into v_count from public.invitations
      where org_id = new.org_id and accepted_at is null and expires_at > now();
  end if;
  if v_count >= v_limit then
    raise exception 'plan_limit_users' using errcode = 'P0001',
      hint = 'El plan actual no permite más usuarios.';
  end if;
  return new;
end;
$$;

create trigger memberships_limit before insert on public.memberships
  for each row execute function public.enforce_member_limit();
create trigger invitations_limit before insert on public.invitations
  for each row execute function public.enforce_member_limit();

-- Never leave an organization without an owner.
create or replace function public.protect_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owners integer;
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    -- org is being deleted (cascade): allow
    if not exists (select 1 from public.organizations where id = old.org_id) then
      return coalesce(new, old);
    end if;
    select count(*) into v_owners from public.memberships
      where org_id = old.org_id and role = 'owner' and user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'last_owner' using errcode = 'P0001',
        hint = 'La empresa debe tener al menos un propietario.';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger memberships_protect_owner before update or delete on public.memberships
  for each row execute function public.protect_last_owner();

-- ---------------------------------------------------------------------------
-- RPC: create organization (caller becomes owner)
-- ---------------------------------------------------------------------------
create or replace function public.create_organization(
  p_name text,
  p_slug text,
  p_currency text default 'ARS',
  p_industry text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_org    uuid;
  v_limit  integer;
  v_owned  integer;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  -- Organization limit = most generous plan among orgs the user owns (free if none).
  select max(coalesce(p.max_organizations, 2147483647)) into v_limit
    from public.memberships m
    join public.plans p on p.id = public.org_plan(m.org_id)
    where m.user_id = v_user and m.role = 'owner';
  v_limit := coalesce(v_limit, (select max_organizations from public.plans where id = 'free'));

  select count(*) into v_owned from public.memberships where user_id = v_user and role = 'owner';
  if v_limit is not null and v_owned >= v_limit then
    raise exception 'plan_limit_organizations' using errcode = 'P0001',
      hint = 'Tu plan no permite crear más empresas.';
  end if;

  insert into public.organizations (name, slug, currency, industry, created_by)
  values (trim(p_name), lower(trim(p_slug)), upper(coalesce(p_currency, 'ARS')), p_industry, v_user)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'owner');
  insert into public.subscriptions (org_id, plan, status) values (v_org, 'free', 'active');

  -- Default categories
  insert into public.categories (org_id, name, kind, is_system) values
    (v_org, 'Ventas', 'income', true),
    (v_org, 'Servicios', 'income', false),
    (v_org, 'Otros ingresos', 'income', false),
    (v_org, 'Compras de mercadería', 'expense', true),
    (v_org, 'Sueldos', 'expense', false),
    (v_org, 'Alquiler', 'expense', false),
    (v_org, 'Servicios e impuestos', 'expense', false),
    (v_org, 'Marketing', 'expense', false),
    (v_org, 'Otros gastos', 'expense', false),
    (v_org, 'General', 'product', false);

  return v_org;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: accept invitation (email must match the authenticated user)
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

-- Lookup invitation details (only for the invited email).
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
