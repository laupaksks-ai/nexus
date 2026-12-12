-- VETGUARD: las 9 migraciones en un solo archivo, para pegar UNA vez en Supabase → SQL Editor → Run.
-- Usalo solo si en Table Editor no aparecen todavía tablas como 'animals'.

-- ===== supabase/migrations/20261211000001_core.sql =====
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

-- ===== supabase/migrations/20261211000002_animals.sql =====
-- =============================================================================
-- VETGUARD — Especies, establecimientos y registro de animales
-- =============================================================================
-- Las claves foráneas compuestas (org_id, id) impiden referenciar registros de
-- otra organización aunque se conozca su UUID.
-- =============================================================================

create type public.animal_sex as enum ('male', 'female', 'unknown');
create type public.health_status as enum (
  'healthy',      -- Sano / sin novedades
  'observation',  -- En observación
  'sick',         -- Con signos clínicos
  'treatment',    -- En tratamiento (indicado por veterinario)
  'isolation',    -- Aislamiento indicado por profesional
  'deceased',     -- Fallecido
  'transferred'   -- Vendido / transferido / baja
);

-- ---------------------------------------------------------------------------
-- Especies (configurables por organización)
-- ---------------------------------------------------------------------------
create table public.species (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations (id) on delete cascade,
  code        text not null check (code ~ '^[a-z0-9_]{2,30}$'),
  name        text not null check (char_length(name) between 2 and 60),
  icon        text not null default 'paw' check (char_length(icon) <= 30),
  is_system   boolean not null default false,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, code)
);

-- ---------------------------------------------------------------------------
-- Establecimientos / ubicaciones
-- ---------------------------------------------------------------------------
create table public.establishments (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete cascade,
  name             text not null check (char_length(name) between 2 and 120),
  kind             text not null default 'campo' check (kind in ('campo', 'tambo', 'haras', 'feedlot', 'granja', 'refugio', 'clinica', 'domicilio', 'via_publica', 'otro')),
  address          text check (char_length(address) <= 200),
  locality         text check (char_length(locality) <= 120),
  zone             text check (char_length(zone) <= 80), -- zona / sector sanitario
  latitude         numeric(9, 6) check (latitude between -90 and 90),
  longitude        numeric(9, 6) check (longitude between -180 and 180),
  responsible_name text check (char_length(responsible_name) <= 120),
  phone            text check (char_length(phone) <= 40),
  registry_number  text check (char_length(registry_number) <= 60), -- RENSPA u otro registro
  notes            text check (char_length(notes) <= 2000),
  active           boolean not null default true,
  created_by       uuid references auth.users (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (org_id, id),
  check ((latitude is null) = (longitude is null))
);
create index establishments_org_idx on public.establishments (org_id, name);
create trigger establishments_updated_at before update on public.establishments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Animales
-- ---------------------------------------------------------------------------
create table public.animals (
  id                      uuid primary key default gen_random_uuid(),
  org_id                  uuid not null references public.organizations (id) on delete cascade,
  code                    text not null check (char_length(code) between 1 and 40), -- identificador interno
  name                    text check (char_length(name) <= 120),
  species_id              uuid not null,
  breed                   text check (char_length(breed) <= 80),
  sex                     public.animal_sex not null default 'unknown',
  birth_date              date check (birth_date <= current_date + 1),
  birth_date_estimated    boolean not null default false,
  color                   text check (char_length(color) <= 80),
  markings                text check (char_length(markings) <= 500), -- señas particulares
  tag_number              text check (char_length(tag_number) <= 60), -- caravana / identificación visible
  microchip               text check (microchip ~ '^[0-9A-Za-z]{6,23}$'),
  establishment_id        uuid,
  location_detail         text check (char_length(location_detail) <= 120), -- potrero, box, corral…
  health_status           public.health_status not null default 'healthy',
  responsible_id          uuid references auth.users (id) on delete set null,
  owner_name              text check (char_length(owner_name) <= 120), -- propietario / tenedor (dato personal)
  owner_contact           text check (char_length(owner_contact) <= 120),
  notes                   text check (char_length(notes) <= 4000),
  photo_path              text check (char_length(photo_path) <= 300),
  qr_token                uuid not null unique default gen_random_uuid(),
  archived_at             timestamptz,
  archived_reason         text check (char_length(archived_reason) <= 300),
  created_by              uuid references auth.users (id) on delete set null default auth.uid(),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, code),
  foreign key (org_id, species_id) references public.species (org_id, id) on delete restrict,
  foreign key (org_id, establishment_id) references public.establishments (org_id, id) on delete restrict
);
create index animals_org_idx on public.animals (org_id, created_at desc);
create index animals_species_idx on public.animals (org_id, species_id);
create index animals_est_idx on public.animals (org_id, establishment_id);
create index animals_name_idx on public.animals (org_id, lower(name));
create unique index animals_tag_unique on public.animals (org_id, lower(tag_number)) where tag_number is not null;
create unique index animals_chip_unique on public.animals (org_id, upper(microchip)) where microchip is not null;

create trigger animals_updated_at before update on public.animals
  for each row execute function public.set_updated_at();

-- Código interno automático (VG-0001) si no se informa.
create or replace function public.animals_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.code is null or btrim(new.code) = '' then
    new.code := 'VG-' || lpad(public.next_counter(new.org_id, 'animal')::text, 4, '0');
  end if;
  new.code := upper(btrim(new.code));
  new.tag_number := nullif(btrim(new.tag_number), '');
  new.microchip := nullif(upper(btrim(new.microchip)), '');
  return new;
end;
$$;

create trigger animals_defaults before insert or update on public.animals
  for each row execute function public.animals_defaults();

-- El token QR no se modifica salvo regeneración explícita (rotate_animal_qr).
create or replace function public.protect_qr_token()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.qr_token is distinct from old.qr_token and coalesce(current_setting('vetguard.rotating_qr', true), '') <> 'on' then
    new.qr_token := old.qr_token;
  end if;
  return new;
end;
$$;

create trigger animals_protect_qr before update on public.animals
  for each row execute function public.protect_qr_token();

-- ===== supabase/migrations/20261211000003_health.sql =====
-- =============================================================================
-- VETGUARD — Actuaciones sanitarias, inspecciones, incidentes, observaciones,
-- adjuntos, tareas (calendario) y protocolos.
-- =============================================================================
-- Trazabilidad
--   * Las actuaciones, inspecciones, incidentes y observaciones NO se eliminan:
--     se ANULAN con motivo (voided_at / void_reason). Un registro anulado no
--     puede modificarse.
--   * Un animal con historial no puede eliminarse (FK restrict): se da de baja.
--   * client_uuid permite sincronizar registros creados sin conexión de forma
--     idempotente (el mismo registro nunca se duplica).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Actuaciones sanitarias (vacunaciones, desparasitaciones, tratamientos…)
-- ---------------------------------------------------------------------------
create table public.health_events (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete cascade,
  animal_id        uuid not null,
  kind             text not null check (kind in ('vaccination', 'deworming', 'treatment', 'vet_control', 'exam', 'procedure', 'other')),
  event_date       date not null check (event_date <= current_date + 1),
  product          text check (char_length(product) <= 160),    -- producto / vacuna / estudio
  dose             text check (char_length(dose) <= 120),       -- tal como fue indicada por el profesional
  route            text check (char_length(route) <= 60),
  batch            text check (char_length(batch) <= 60),       -- lote / serie
  prescribed_by    text check (char_length(prescribed_by) <= 160), -- veterinario/a que indicó
  administered_by  text check (char_length(administered_by) <= 160),
  next_due_date    date,
  notes            text check (char_length(notes) <= 4000),
  incident_id      uuid,
  client_uuid      uuid,
  created_by       uuid references auth.users (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  voided_at        timestamptz,
  voided_by        uuid references auth.users (id) on delete set null,
  void_reason      text check (char_length(void_reason) <= 300),
  unique (org_id, id),
  unique (org_id, client_uuid),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete restrict,
  -- Un tratamiento siempre registra qué profesional lo indicó.
  constraint treatment_requires_prescriber check (kind <> 'treatment' or prescribed_by is not null),
  check (next_due_date is null or next_due_date >= event_date),
  check ((voided_at is null) = (void_reason is null))
);
create index health_events_animal_idx on public.health_events (org_id, animal_id, event_date desc);
create index health_events_kind_idx on public.health_events (org_id, kind, event_date desc);
create trigger health_events_updated_at before update on public.health_events
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Incidentes / casos sanitarios
-- ---------------------------------------------------------------------------
create table public.incidents (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations (id) on delete cascade,
  code                text not null,
  title               text not null check (char_length(title) between 3 and 160),
  description         text check (char_length(description) <= 6000),
  animal_id           uuid,
  establishment_id    uuid,
  species_id          uuid,
  affected_count      integer not null default 1 check (affected_count between 1 and 100000),
  signs               text[] not null default '{}' check (cardinality(signs) <= 40),
  severity            text not null default 'moderate' check (severity in ('low', 'moderate', 'high', 'critical')),
  status              text not null default 'open' check (status in ('open', 'monitoring', 'resolved', 'closed', 'dismissed')),
  suspected_outbreak  boolean not null default false,
  zoonotic_suspicion  boolean not null default false,
  vet_notified        boolean not null default false,
  vet_name            text check (char_length(vet_name) <= 160),
  occurred_at         timestamptz not null default now(),
  resolved_at         timestamptz,
  resolution          text check (char_length(resolution) <= 4000),
  assigned_to         uuid references auth.users (id) on delete set null,
  source              text not null default 'manual' check (source in ('manual', 'inspection', 'intelligence', 'field')),
  inspection_id       uuid,
  ai_analysis_id      uuid,
  client_uuid         uuid,
  created_by          uuid references auth.users (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (org_id, id),
  unique (org_id, code),
  unique (org_id, client_uuid),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete restrict,
  foreign key (org_id, establishment_id) references public.establishments (org_id, id) on delete restrict,
  foreign key (org_id, species_id) references public.species (org_id, id) on delete restrict
);
create index incidents_org_idx on public.incidents (org_id, occurred_at desc);
create index incidents_animal_idx on public.incidents (org_id, animal_id);
create index incidents_status_idx on public.incidents (org_id, status);
create trigger incidents_updated_at before update on public.incidents
  for each row execute function public.set_updated_at();

alter table public.health_events
  add foreign key (org_id, incident_id) references public.incidents (org_id, id) on delete set null (incident_id);

create or replace function public.incidents_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.code := 'CASO-' || lpad(public.next_counter(new.org_id, 'incident')::text, 4, '0');
    if new.animal_id is not null then
      select coalesce(new.establishment_id, a.establishment_id), coalesce(new.species_id, a.species_id)
        into new.establishment_id, new.species_id
        from public.animals a where a.id = new.animal_id and a.org_id = new.org_id;
    end if;
  else
    new.code := old.code;
  end if;
  if new.status in ('resolved', 'closed') and new.resolved_at is null then
    new.resolved_at := now();
  elsif new.status in ('open', 'monitoring') then
    new.resolved_at := null;
  end if;
  return new;
end;
$$;

create trigger incidents_defaults before insert or update on public.incidents
  for each row execute function public.incidents_defaults();

-- Bitácora del caso (solo se agregan entradas)
create table public.incident_updates (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  incident_id  uuid not null,
  body         text not null check (char_length(body) between 1 and 4000),
  status_from  text,
  status_to    text,
  author_id    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  foreign key (org_id, incident_id) references public.incidents (org_id, id) on delete cascade
);
create index incident_updates_idx on public.incident_updates (incident_id, created_at);

-- ---------------------------------------------------------------------------
-- Inspecciones de campo
-- ---------------------------------------------------------------------------
create table public.inspections (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations (id) on delete cascade,
  kind                text not null default 'individual' check (kind in ('individual', 'group', 'biosecurity')),
  performed_at        timestamptz not null default now(),
  inspector_id        uuid references auth.users (id) on delete set null default auth.uid(),
  establishment_id    uuid,
  animal_id           uuid,
  group_label         text check (char_length(group_label) <= 120),
  group_size          integer check (group_size between 1 and 100000),
  species_id          uuid,
  body_condition      numeric(2, 1) check (body_condition between 1 and 5),
  temperature_c       numeric(4, 1) check (temperature_c between 30 and 45),
  behavior            text check (behavior in ('normal', 'apathetic', 'restless', 'aggressive', 'isolated', 'other')),
  feeding             text check (feeding in ('normal', 'reduced', 'absent', 'increased', 'unknown')),
  general_state       text check (general_state in ('good', 'fair', 'poor', 'critical')),
  lesions             text check (char_length(lesions) <= 2000),
  clinical_signs      text[] not null default '{}' check (cardinality(clinical_signs) <= 40),
  observations        text check (char_length(observations) <= 4000),
  actions_taken       text check (char_length(actions_taken) <= 2000),
  follow_up_required  boolean not null default false,
  follow_up_date      date,
  checklist           jsonb not null default '{}'::jsonb,
  latitude            numeric(9, 6) check (latitude between -90 and 90),
  longitude           numeric(9, 6) check (longitude between -180 and 180),
  session_id          uuid, -- jornada de inspección
  client_uuid         uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  voided_at           timestamptz,
  voided_by           uuid references auth.users (id) on delete set null,
  void_reason         text check (char_length(void_reason) <= 300),
  unique (org_id, id),
  unique (org_id, client_uuid),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete restrict,
  foreign key (org_id, establishment_id) references public.establishments (org_id, id) on delete restrict,
  foreign key (org_id, species_id) references public.species (org_id, id) on delete restrict,
  check (animal_id is not null or group_label is not null or kind = 'biosecurity'),
  check ((voided_at is null) = (void_reason is null))
);
create index inspections_org_idx on public.inspections (org_id, performed_at desc);
create index inspections_animal_idx on public.inspections (org_id, animal_id, performed_at desc);
create index inspections_session_idx on public.inspections (org_id, session_id);
create trigger inspections_updated_at before update on public.inspections
  for each row execute function public.set_updated_at();

alter table public.incidents
  add foreign key (org_id, inspection_id) references public.inspections (org_id, id) on delete set null (inspection_id);

create or replace function public.inspections_defaults()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.animal_id is not null then
    select coalesce(new.establishment_id, a.establishment_id), coalesce(new.species_id, a.species_id)
      into new.establishment_id, new.species_id
      from public.animals a where a.id = new.animal_id and a.org_id = new.org_id;
  end if;
  return new;
end;
$$;

create trigger inspections_defaults before insert on public.inspections
  for each row execute function public.inspections_defaults();

-- ---------------------------------------------------------------------------
-- Observaciones sobre un animal
-- ---------------------------------------------------------------------------
create table public.animal_notes (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations (id) on delete cascade,
  animal_id    uuid not null,
  body         text not null check (char_length(body) between 1 and 4000),
  is_concern   boolean not null default false, -- observación preocupante
  author_id    uuid references auth.users (id) on delete set null default auth.uid(),
  client_uuid  uuid,
  created_at   timestamptz not null default now(),
  voided_at    timestamptz,
  voided_by    uuid references auth.users (id) on delete set null,
  void_reason  text check (char_length(void_reason) <= 300),
  unique (org_id, client_uuid),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete restrict,
  check ((voided_at is null) = (void_reason is null))
);
create index animal_notes_idx on public.animal_notes (org_id, animal_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Fotografías y documentos (archivos en Supabase Storage, bucket privado)
-- ---------------------------------------------------------------------------
create table public.attachments (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  animal_id     uuid,
  entity_type   text not null check (entity_type in ('animal', 'inspection', 'incident', 'health_event')),
  entity_id     uuid not null,
  storage_path  text not null unique check (char_length(storage_path) <= 300),
  file_name     text not null check (char_length(file_name) <= 200),
  mime_type     text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes    integer not null check (size_bytes between 1 and 10485760),
  kind          text not null default 'photo' check (kind in ('photo', 'document')),
  caption       text check (char_length(caption) <= 300),
  client_uuid   uuid,
  uploaded_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (org_id, client_uuid),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete cascade,
  check (storage_path like org_id::text || '/%')
);
create index attachments_entity_idx on public.attachments (org_id, entity_type, entity_id);
create index attachments_animal_idx on public.attachments (org_id, animal_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Protocolos sanitarios (sujetos a validación veterinaria)
-- ---------------------------------------------------------------------------
create table public.protocols (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  name               text not null check (char_length(name) between 3 and 120),
  species_id         uuid not null,
  kind               text not null check (kind in ('vaccination', 'deworming', 'vet_control', 'inspection')),
  description        text check (char_length(description) <= 4000),
  product_hint       text check (char_length(product_hint) <= 160), -- producto indicado por el profesional
  min_age_days       integer not null default 0 check (min_age_days >= 0),
  max_age_days       integer check (max_age_days is null or max_age_days >= min_age_days),
  interval_days      integer not null check (interval_days between 1 and 3650),
  context            text check (char_length(context) <= 300),
  status             text not null default 'draft' check (status in ('draft', 'validated', 'archived')),
  validated_by_name  text check (char_length(validated_by_name) <= 160),
  validated_license  text check (char_length(validated_license) <= 60),
  validated_at       timestamptz,
  validated_by_user  uuid references auth.users (id) on delete set null,
  created_by         uuid references auth.users (id) on delete set null default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, species_id) references public.species (org_id, id) on delete restrict,
  constraint protocol_validation_complete check (
    status <> 'validated' or (validated_by_name is not null and validated_license is not null and validated_at is not null)
  )
);
create trigger protocols_updated_at before update on public.protocols
  for each row execute function public.set_updated_at();

-- Solo un Administrador registra la validación veterinaria; cualquier cambio
-- de contenido de un protocolo validado lo devuelve a borrador.
create or replace function public.protocols_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'validated' and (tg_op = 'INSERT' or old.status <> 'validated') then
    if auth.uid() is not null and not public.has_org_role(new.org_id, '{admin}') then
      raise exception 'validation_requires_admin' using errcode = '42501';
    end if;
    new.validated_at := coalesce(new.validated_at, now());
    new.validated_by_user := auth.uid();
  elsif tg_op = 'UPDATE' and old.status = 'validated' and new.status = 'validated' and (
      new.name, new.species_id, new.kind, new.product_hint, new.min_age_days, new.max_age_days, new.interval_days, new.context
    ) is distinct from (
      old.name, old.species_id, old.kind, old.product_hint, old.min_age_days, old.max_age_days, old.interval_days, old.context
    ) then
    new.status := 'draft';
    new.validated_at := null;
    new.validated_by_name := null;
    new.validated_license := null;
    new.validated_by_user := null;
  end if;
  return new;
end;
$$;

create trigger protocols_guard before insert or update on public.protocols
  for each row execute function public.protocols_guard();

-- ---------------------------------------------------------------------------
-- Tareas / agenda sanitaria (calendario)
-- ---------------------------------------------------------------------------
create table public.tasks (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations (id) on delete cascade,
  kind              text not null check (kind in ('vaccination', 'deworming', 'inspection', 'vet_control', 'treatment_followup', 'follow_up', 'reminder', 'other')),
  title             text not null check (char_length(title) between 3 and 160),
  description       text check (char_length(description) <= 2000),
  due_date          date not null,
  animal_id         uuid,
  establishment_id  uuid,
  incident_id       uuid,
  assigned_to       uuid references auth.users (id) on delete set null,
  priority          text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  status            text not null default 'pending' check (status in ('pending', 'done', 'cancelled')),
  completed_at      timestamptz,
  completed_by      uuid references auth.users (id) on delete set null,
  completion_notes  text check (char_length(completion_notes) <= 2000),
  source            text not null default 'manual' check (source in ('manual', 'protocol', 'health_event', 'inspection', 'incident')),
  protocol_id       uuid,
  origin_id         uuid, -- registro que originó la tarea (actuación o inspección)
  created_by        uuid references auth.users (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete cascade,
  foreign key (org_id, establishment_id) references public.establishments (org_id, id) on delete set null (establishment_id),
  foreign key (org_id, incident_id) references public.incidents (org_id, id) on delete set null (incident_id),
  foreign key (org_id, protocol_id) references public.protocols (org_id, id) on delete set null (protocol_id)
);
create index tasks_due_idx on public.tasks (org_id, status, due_date);
create index tasks_animal_idx on public.tasks (org_id, animal_id);
create unique index tasks_protocol_pending_unique on public.tasks (org_id, protocol_id, animal_id) where status = 'pending' and protocol_id is not null;
create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

create or replace function public.tasks_completion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.completed_at := coalesce(new.completed_at, now());
    new.completed_by := coalesce(new.completed_by, auth.uid());
  elsif new.status = 'pending' then
    new.completed_at := null;
    new.completed_by := null;
  end if;
  return new;
end;
$$;

create trigger tasks_completion before insert or update on public.tasks
  for each row execute function public.tasks_completion();

-- Una actuación con próxima fecha genera automáticamente la tarea de seguimiento.
create or replace function public.health_events_schedule_next()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_label text;
  v_animal text;
begin
  if new.next_due_date is null or new.voided_at is not null then
    return null;
  end if;
  v_kind := case new.kind
    when 'vaccination' then 'vaccination'
    when 'deworming' then 'deworming'
    when 'treatment' then 'treatment_followup'
    when 'vet_control' then 'vet_control'
    else 'follow_up' end;
  v_label := case new.kind
    when 'vaccination' then 'Vacunación'
    when 'deworming' then 'Desparasitación'
    when 'treatment' then 'Seguimiento de tratamiento'
    when 'vet_control' then 'Control veterinario'
    else 'Seguimiento' end;
  select coalesce(a.name, a.code) into v_animal from public.animals a where a.id = new.animal_id;
  insert into public.tasks (org_id, kind, title, description, due_date, animal_id, source, origin_id, priority, created_by)
  values (new.org_id, v_kind,
          left(v_label || coalesce(' — ' || new.product, '') || ' (' || coalesce(v_animal, 'animal') || ')', 160),
          'Generada automáticamente a partir de la actuación del ' || to_char(new.event_date, 'DD/MM/YYYY') || '.',
          new.next_due_date, new.animal_id, 'health_event', new.id,
          case when new.kind = 'treatment' then 'high' else 'normal' end,
          new.created_by);
  return null;
end;
$$;

create trigger health_events_schedule_next after insert on public.health_events
  for each row execute function public.health_events_schedule_next();

-- Una inspección que requiere seguimiento genera la tarea correspondiente.
create or replace function public.inspections_schedule_follow_up()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target text;
begin
  if not new.follow_up_required then
    return null;
  end if;
  if new.animal_id is not null then
    select coalesce(a.name, a.code) into v_target from public.animals a where a.id = new.animal_id;
  else
    v_target := coalesce(new.group_label, 'inspección de bioseguridad');
  end if;
  insert into public.tasks (org_id, kind, title, description, due_date, animal_id, establishment_id, source, origin_id, priority, created_by)
  values (new.org_id, 'follow_up',
          left('Seguimiento de inspección — ' || coalesce(v_target, ''), 160),
          left(coalesce(new.observations, 'Seguimiento indicado en la inspección.'), 2000),
          coalesce(new.follow_up_date, (new.performed_at at time zone 'UTC')::date + 3),
          new.animal_id, new.establishment_id, 'inspection', new.id,
          case when new.general_state in ('poor', 'critical') then 'high' else 'normal' end,
          new.inspector_id);
  return null;
end;
$$;

create trigger inspections_schedule_follow_up after insert on public.inspections
  for each row execute function public.inspections_schedule_follow_up();

-- ---------------------------------------------------------------------------
-- Registros anulados: inmutables
-- ---------------------------------------------------------------------------
create or replace function public.prevent_voided_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.voided_at is not null then
    raise exception 'record_voided' using errcode = 'P0001',
      hint = 'El registro fue anulado y ya no puede modificarse.';
  end if;
  if new.voided_at is not null and old.voided_at is null then
    new.voided_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger health_events_voided before update on public.health_events
  for each row execute function public.prevent_voided_change();
create trigger inspections_voided before update on public.inspections
  for each row execute function public.prevent_voided_change();
create trigger animal_notes_voided before update on public.animal_notes
  for each row execute function public.prevent_voided_change();

-- Al anular una actuación o inspección se cancelan sus tareas pendientes.
create or replace function public.cancel_tasks_of_voided()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.voided_at is not null and old.voided_at is null then
    update public.tasks set status = 'cancelled', completion_notes = 'Cancelada: el registro de origen fue anulado.'
      where org_id = new.org_id and origin_id = new.id and status = 'pending';
  end if;
  return null;
end;
$$;

create trigger health_events_cancel_tasks after update on public.health_events
  for each row execute function public.cancel_tasks_of_voided();
create trigger inspections_cancel_tasks after update on public.inspections
  for each row execute function public.cancel_tasks_of_voided();

-- ---------------------------------------------------------------------------
-- RPC: generar tareas a partir de un protocolo VALIDADO
-- ---------------------------------------------------------------------------
create or replace function public.generate_protocol_tasks(p_protocol uuid, p_horizon_days integer default 60)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_p     public.protocols;
  v_count integer;
begin
  select * into v_p from public.protocols where id = p_protocol;
  if not found or not public.can_manage(v_p.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if v_p.status <> 'validated' then
    raise exception 'protocol_not_validated' using errcode = 'P0001',
      hint = 'Solo los protocolos validados por un profesional veterinario generan tareas.';
  end if;

  with candidates as (
    select a.id, coalesce(a.name, a.code) as label, a.establishment_id, a.birth_date,
           (select max(h.event_date) from public.health_events h
             where h.org_id = a.org_id and h.animal_id = a.id and h.voided_at is null
               and h.kind = case v_p.kind when 'inspection' then 'exam' else v_p.kind end) as last_event,
           (select max(i.performed_at)::date from public.inspections i
             where v_p.kind = 'inspection' and i.org_id = a.org_id and i.animal_id = a.id and i.voided_at is null) as last_inspection
    from public.animals a
    where a.org_id = v_p.org_id
      and a.species_id = v_p.species_id
      and a.archived_at is null
      and a.health_status not in ('deceased', 'transferred')
      and (a.birth_date is null or current_date - a.birth_date >= v_p.min_age_days or v_p.min_age_days = 0)
      and (v_p.max_age_days is null or a.birth_date is null or current_date - a.birth_date <= v_p.max_age_days)
  ), due as (
    select c.*,
      greatest(
        current_date,
        coalesce(
          greatest(c.last_event, c.last_inspection) + v_p.interval_days,
          c.birth_date + v_p.min_age_days,
          current_date
        )
      ) as due_date
    from candidates c
  )
  insert into public.tasks (org_id, kind, title, description, due_date, animal_id, establishment_id, source, protocol_id)
  select v_p.org_id, v_p.kind,
         left(v_p.name || ' (' || d.label || ')', 160),
         left('Protocolo validado por ' || v_p.validated_by_name || ' (mat. ' || v_p.validated_license || ').'
              || coalesce(' Producto indicado: ' || v_p.product_hint || '.', ''), 2000),
         d.due_date, d.id, d.establishment_id, 'protocol', v_p.id
  from due d
  where d.due_date <= current_date + p_horizon_days
  on conflict do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- RPC: regenerar el código QR de un animal (invalida etiquetas anteriores)
-- ---------------------------------------------------------------------------
create or replace function public.rotate_animal_qr(p_animal uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_token uuid := gen_random_uuid();
begin
  select org_id into v_org from public.animals where id = p_animal;
  if v_org is null or not public.can_manage(v_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  perform set_config('vetguard.rotating_qr', 'on', true);
  update public.animals set qr_token = v_token where id = p_animal;
  perform set_config('vetguard.rotating_qr', 'off', true);
  return v_token;
end;
$$;

-- Resolver un QR: solo devuelve el animal si el usuario pertenece a su organización.
create or replace function public.resolve_qr(p_token uuid)
returns table (animal_id uuid, org_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.org_id from public.animals a
  where a.qr_token = p_token and public.is_org_member(a.org_id);
$$;

-- ===== supabase/migrations/20261211000004_alerts_ai_audit.sql =====
-- =============================================================================
-- VETGUARD — Motor de alertas, inteligencia (IA) y auditoría
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Reglas de alerta (configurables por organización)
-- ---------------------------------------------------------------------------
-- category = 'operational': vencimientos y estados registrados por personas.
-- category = 'clinical'   : criterios sanitarios. Vienen DESACTIVADAS y solo
--                           pueden activarse registrando la revisión de un
--                           profesional veterinario (nombre + matrícula).
create table public.alert_rules (
  id                 uuid primary key default gen_random_uuid(),
  org_id             uuid not null references public.organizations (id) on delete cascade,
  key                text not null check (key ~ '^[a-z_]{3,40}$'),
  name               text not null check (char_length(name) <= 120),
  description        text not null default '' check (char_length(description) <= 600),
  category           text not null check (category in ('operational', 'clinical')),
  severity           text not null check (severity in ('critical', 'high', 'moderate', 'info')),
  enabled            boolean not null default true,
  params             jsonb not null default '{}'::jsonb,
  reviewed_by_name   text check (char_length(reviewed_by_name) <= 160),
  reviewed_license   text check (char_length(reviewed_license) <= 60),
  reviewed_at        timestamptz,
  updated_at         timestamptz not null default now(),
  unique (org_id, key),
  constraint clinical_rule_requires_review check (
    category <> 'clinical' or not enabled
    or (reviewed_by_name is not null and reviewed_license is not null and reviewed_at is not null)
  )
);
create trigger alert_rules_updated_at before update on public.alert_rules
  for each row execute function public.set_updated_at();

-- Si cambian los parámetros de una regla clínica, la revisión anterior caduca.
create or replace function public.alert_rules_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.key <> old.key or new.category <> old.category then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if new.category = 'clinical' and new.params is distinct from old.params
     and new.reviewed_at is not distinct from old.reviewed_at then
    new.enabled := false;
    new.reviewed_by_name := null;
    new.reviewed_license := null;
    new.reviewed_at := null;
  end if;
  return new;
end;
$$;

create trigger alert_rules_guard before update on public.alert_rules
  for each row execute function public.alert_rules_guard();

create or replace function public.seed_alert_rules(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.alert_rules (org_id, key, name, description, category, severity, enabled, params) values
    (p_org, 'vaccination_due', 'Vacunaciones próximas', 'Vacunaciones programadas que vencen dentro del plazo indicado.', 'operational', 'moderate', true, '{"days": 7}'),
    (p_org, 'deworming_due', 'Desparasitaciones programadas', 'Desparasitaciones programadas que vencen dentro del plazo indicado.', 'operational', 'moderate', true, '{"days": 7}'),
    (p_org, 'control_due', 'Controles e inspecciones pendientes', 'Controles veterinarios e inspecciones programadas próximas.', 'operational', 'info', true, '{"days": 7}'),
    (p_org, 'followup_due', 'Seguimientos de tratamiento', 'Seguimientos de tratamientos o inspecciones que vencen pronto.', 'operational', 'high', true, '{"days": 2}'),
    (p_org, 'task_overdue', 'Tareas vencidas', 'Tareas pendientes cuya fecha ya pasó. Pasan a críticas tras el número de días indicado.', 'operational', 'high', true, '{"critical_after_days": 14}'),
    (p_org, 'incident_critical', 'Casos registrados como críticos', 'Casos abiertos que una persona clasificó con severidad crítica.', 'operational', 'critical', true, '{}'),
    (p_org, 'suspected_outbreak', 'Sospecha de brote registrada', 'Casos abiertos marcados como sospecha de brote.', 'operational', 'critical', true, '{}'),
    (p_org, 'incident_unresolved', 'Casos sin resolver', 'Casos abiertos o en seguimiento por más días de los indicados.', 'operational', 'high', true, '{"days": 7}'),
    (p_org, 'repeated_incidents', 'Incidentes repetidos en un animal', 'Animales con varios incidentes en el período. Criterio clínico: requiere revisión veterinaria para activarse.', 'clinical', 'high', false, '{"count": 3, "days": 90}'),
    (p_org, 'concern_observations', 'Observaciones preocupantes reiteradas', 'Animales con varias observaciones marcadas como preocupantes. Requiere revisión veterinaria.', 'clinical', 'high', false, '{"count": 2, "days": 14}'),
    (p_org, 'low_body_condition', 'Condición corporal baja', 'Última inspección con condición corporal igual o menor al umbral. Requiere revisión veterinaria.', 'clinical', 'high', false, '{"max": 2, "days": 30}'),
    (p_org, 'incident_cluster', 'Concentración de casos en un establecimiento', 'Varios casos en un mismo establecimiento en pocos días. Requiere revisión veterinaria.', 'clinical', 'critical', false, '{"count": 3, "days": 14}')
  on conflict (org_id, key) do nothing;
$$;

-- ---------------------------------------------------------------------------
-- Alertas
-- ---------------------------------------------------------------------------
create table public.alerts (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations (id) on delete cascade,
  rule_key          text not null, -- 'manual' para alertas cargadas por personas
  dedupe_key        text not null,
  severity          text not null check (severity in ('critical', 'high', 'moderate', 'info')),
  title             text not null check (char_length(title) <= 200),
  detail            text check (char_length(detail) <= 2000),
  animal_id         uuid,
  establishment_id  uuid,
  incident_id       uuid,
  task_id           uuid,
  status            text not null default 'open' check (status in ('open', 'acknowledged', 'resolved', 'dismissed')),
  assigned_to       uuid references auth.users (id) on delete set null,
  due_date          date,
  notes             text check (char_length(notes) <= 2000),
  auto_resolved     boolean not null default false,
  first_seen_at     timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),
  resolved_at       timestamptz,
  resolved_by       uuid references auth.users (id) on delete set null,
  created_by        uuid references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (org_id, dedupe_key),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete cascade,
  foreign key (org_id, establishment_id) references public.establishments (org_id, id) on delete cascade,
  foreign key (org_id, incident_id) references public.incidents (org_id, id) on delete cascade,
  foreign key (org_id, task_id) references public.tasks (org_id, id) on delete cascade
);
create index alerts_status_idx on public.alerts (org_id, status, severity);
create trigger alerts_updated_at before update on public.alerts
  for each row execute function public.set_updated_at();

create or replace function public.alerts_status_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status in ('resolved', 'dismissed') and old.status not in ('resolved', 'dismissed') then
    new.resolved_at := now();
    if auth.uid() is not null and coalesce(current_setting('vetguard.alert_engine', true), '') <> 'on' then
      new.resolved_by := auth.uid();
      new.auto_resolved := false;
    end if;
  elsif new.status in ('open', 'acknowledged') then
    new.resolved_at := null;
    new.resolved_by := null;
  end if;
  return new;
end;
$$;

create trigger alerts_status_change before update on public.alerts
  for each row execute function public.alerts_status_change();

-- ---------------------------------------------------------------------------
-- Motor de alertas: recalcula las condiciones de las reglas activas.
--   * crea alertas nuevas, mantiene las existentes y
--   * resuelve automáticamente las que dejaron de cumplirse.
--   * Una alerta descartada por una persona no se reabre por la misma causa.
-- ---------------------------------------------------------------------------
create or replace function public.refresh_alerts(p_org uuid, p_force boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_open integer;
  v_last timestamptz;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select alerts_refreshed_at into v_last from public.organizations where id = p_org for update;
  if not p_force and v_last is not null and v_last > now() - interval '60 seconds' then
    select count(*) into v_open from public.alerts where org_id = p_org and status in ('open', 'acknowledged');
    return v_open;
  end if;
  update public.organizations set alerts_refreshed_at = now() where id = p_org;

  create temporary table if not exists _vg_alerts (
    rule_key text, dedupe_key text, severity text, title text, detail text,
    animal_id uuid, establishment_id uuid, incident_id uuid, task_id uuid, due_date date
  ) on commit drop;
  truncate _vg_alerts;

  -- Tareas próximas por tipo
  insert into _vg_alerts
  select r.key, r.key || ':' || t.id, r.severity,
         t.title,
         'Vence el ' || to_char(t.due_date, 'DD/MM/YYYY') || case when t.due_date = current_date then ' (hoy).' else ' (en ' || (t.due_date - current_date) || ' días).' end,
         t.animal_id, t.establishment_id, t.incident_id, t.id, t.due_date
  from public.alert_rules r
  join public.tasks t on t.org_id = r.org_id and t.status = 'pending'
   and t.due_date between current_date and current_date + coalesce((r.params ->> 'days')::int, 7)
   and t.kind = any (case r.key
        when 'vaccination_due' then array['vaccination']
        when 'deworming_due' then array['deworming']
        when 'control_due' then array['vet_control', 'inspection']
        when 'followup_due' then array['treatment_followup', 'follow_up'] end)
  where r.org_id = p_org and r.enabled and r.key in ('vaccination_due', 'deworming_due', 'control_due', 'followup_due');

  -- Tareas vencidas
  insert into _vg_alerts
  select r.key, r.key || ':' || t.id,
         case when current_date - t.due_date >= coalesce((r.params ->> 'critical_after_days')::int, 14) then 'critical' else r.severity end,
         'Vencida: ' || t.title,
         'Debía realizarse el ' || to_char(t.due_date, 'DD/MM/YYYY') || ' (' || (current_date - t.due_date) || ' días de atraso).',
         t.animal_id, t.establishment_id, t.incident_id, t.id, t.due_date
  from public.alert_rules r
  join public.tasks t on t.org_id = r.org_id and t.status = 'pending' and t.due_date < current_date
  where r.org_id = p_org and r.enabled and r.key = 'task_overdue';

  -- Casos críticos / sospecha de brote / sin resolver
  insert into _vg_alerts
  select r.key, r.key || ':' || i.id, r.severity,
         case r.key
           when 'incident_critical' then 'Caso crítico abierto: ' || i.code || ' — ' || i.title
           when 'suspected_outbreak' then 'Sospecha de brote: ' || i.code || ' — ' || i.title
           else 'Caso sin resolver: ' || i.code || ' — ' || i.title end,
         case r.key
           when 'incident_unresolved' then 'Abierto hace ' || (current_date - i.occurred_at::date) || ' días.'
           else 'Requiere atención y seguimiento profesional.' end,
         i.animal_id, i.establishment_id, i.id, null, null
  from public.alert_rules r
  join public.incidents i on i.org_id = r.org_id and i.status in ('open', 'monitoring')
  where r.org_id = p_org and r.enabled
    and (
      (r.key = 'incident_critical' and i.severity = 'critical')
      or (r.key = 'suspected_outbreak' and i.suspected_outbreak)
      or (r.key = 'incident_unresolved' and i.severity <> 'critical' and not i.suspected_outbreak
          and i.occurred_at < now() - make_interval(days => coalesce((r.params ->> 'days')::int, 7)))
    );

  -- [Clínica] Incidentes repetidos en un animal
  insert into _vg_alerts
  select r.key, r.key || ':' || x.animal_id || ':' || x.last_id, r.severity,
         'Incidentes repetidos: ' || x.label,
         x.n || ' incidentes en los últimos ' || (r.params ->> 'days') || ' días. Criterio revisado por ' || r.reviewed_by_name || '.',
         x.animal_id, x.establishment_id, null, null, null
  from public.alert_rules r
  join lateral (
    select i.animal_id, count(*) as n, (array_agg(i.id order by i.occurred_at desc))[1] as last_id,
           coalesce(a.name, a.code) as label, a.establishment_id
    from public.incidents i join public.animals a on a.id = i.animal_id
    where i.org_id = r.org_id and i.status <> 'dismissed'
      and i.occurred_at > now() - make_interval(days => (r.params ->> 'days')::int)
    group by i.animal_id, a.name, a.code, a.establishment_id
    having count(*) >= (r.params ->> 'count')::int
  ) x on true
  where r.org_id = p_org and r.enabled and r.key = 'repeated_incidents';

  -- [Clínica] Observaciones preocupantes reiteradas
  insert into _vg_alerts
  select r.key, r.key || ':' || x.animal_id || ':' || x.last_id, r.severity,
         'Observaciones preocupantes: ' || x.label,
         x.n || ' observaciones preocupantes en ' || (r.params ->> 'days') || ' días. Criterio revisado por ' || r.reviewed_by_name || '.',
         x.animal_id, x.establishment_id, null, null, null
  from public.alert_rules r
  join lateral (
    select n.animal_id, count(*) as n, (array_agg(n.id order by n.created_at desc))[1] as last_id,
           coalesce(a.name, a.code) as label, a.establishment_id
    from public.animal_notes n join public.animals a on a.id = n.animal_id
    where n.org_id = r.org_id and n.is_concern and n.voided_at is null
      and n.created_at > now() - make_interval(days => (r.params ->> 'days')::int)
    group by n.animal_id, a.name, a.code, a.establishment_id
    having count(*) >= (r.params ->> 'count')::int
  ) x on true
  where r.org_id = p_org and r.enabled and r.key = 'concern_observations';

  -- [Clínica] Condición corporal baja (última inspección)
  insert into _vg_alerts
  select r.key, r.key || ':' || x.id, r.severity,
         'Condición corporal baja: ' || x.label,
         'Condición corporal ' || x.body_condition || ' (escala 1–5) el ' || to_char(x.performed_at, 'DD/MM/YYYY') || '. Criterio revisado por ' || r.reviewed_by_name || '.',
         x.animal_id, x.establishment_id, null, null, null
  from public.alert_rules r
  join lateral (
    select distinct on (i.animal_id) i.id, i.animal_id, i.body_condition, i.performed_at, i.establishment_id,
           coalesce(a.name, a.code) as label
    from public.inspections i join public.animals a on a.id = i.animal_id
    where i.org_id = r.org_id and i.voided_at is null and i.body_condition is not null
      and a.archived_at is null
      and i.performed_at > now() - make_interval(days => (r.params ->> 'days')::int)
    order by i.animal_id, i.performed_at desc
  ) x on x.body_condition <= (r.params ->> 'max')::numeric
  where r.org_id = p_org and r.enabled and r.key = 'low_body_condition';

  -- [Clínica] Concentración de casos en un establecimiento
  insert into _vg_alerts
  select r.key, r.key || ':' || x.establishment_id || ':' || x.last_id, r.severity,
         'Concentración de casos: ' || x.name,
         x.n || ' casos en ' || (r.params ->> 'days') || ' días. Evaluar con el profesional veterinario. Criterio revisado por ' || r.reviewed_by_name || '.',
         null, x.establishment_id, null, null, null
  from public.alert_rules r
  join lateral (
    select i.establishment_id, e.name, count(*) as n, (array_agg(i.id order by i.occurred_at desc))[1] as last_id
    from public.incidents i join public.establishments e on e.id = i.establishment_id
    where i.org_id = r.org_id and i.status <> 'dismissed'
      and i.occurred_at > now() - make_interval(days => (r.params ->> 'days')::int)
    group by i.establishment_id, e.name
    having count(*) >= (r.params ->> 'count')::int
  ) x on true
  where r.org_id = p_org and r.enabled and r.key = 'incident_cluster';

  perform set_config('vetguard.alert_engine', 'on', true);

  -- Altas y actualizaciones
  insert into public.alerts as al (org_id, rule_key, dedupe_key, severity, title, detail, animal_id, establishment_id, incident_id, task_id, due_date)
  select p_org, c.rule_key, c.dedupe_key, c.severity, left(c.title, 200), left(c.detail, 2000),
         c.animal_id, c.establishment_id, c.incident_id, c.task_id, c.due_date
  from _vg_alerts c
  on conflict (org_id, dedupe_key) do update set
    severity = excluded.severity,
    title = excluded.title,
    detail = excluded.detail,
    last_seen_at = now(),
    status = case when al.status = 'resolved' and al.auto_resolved then 'open' else al.status end,
    auto_resolved = case when al.status = 'resolved' and al.auto_resolved then false else al.auto_resolved end;

  -- Resolución automática de lo que dejó de cumplirse
  update public.alerts a set status = 'resolved', auto_resolved = true, resolved_at = now()
  where a.org_id = p_org
    and a.rule_key <> 'manual'
    and a.status in ('open', 'acknowledged')
    and not exists (select 1 from _vg_alerts c where c.dedupe_key = a.dedupe_key);

  perform set_config('vetguard.alert_engine', 'off', true);
  select count(*) into v_open from public.alerts where org_id = p_org and status in ('open', 'acknowledged');
  return v_open;
end;
$$;

-- ---------------------------------------------------------------------------
-- VETGUARD Intelligence: análisis guardados y cuota diaria
-- ---------------------------------------------------------------------------
create table public.ai_analyses (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  animal_id     uuid,
  input_text    text not null check (char_length(input_text) between 3 and 6000),
  image_count   integer not null default 0 check (image_count between 0 and 4),
  result        jsonb not null,
  urgency       text not null check (urgency in ('emergency', 'urgent', 'priority', 'routine')),
  red_flags     text[] not null default '{}',
  model         text not null,
  incident_id   uuid,
  created_by    uuid references auth.users (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  unique (org_id, id),
  foreign key (org_id, animal_id) references public.animals (org_id, id) on delete set null (animal_id),
  foreign key (org_id, incident_id) references public.incidents (org_id, id) on delete set null (incident_id)
);
create index ai_analyses_idx on public.ai_analyses (org_id, created_at desc);

alter table public.incidents
  add foreign key (org_id, ai_analysis_id) references public.ai_analyses (org_id, id) on delete set null (ai_analysis_id);

create table public.ai_usage (
  org_id  uuid not null references public.organizations (id) on delete cascade,
  day     date not null,
  count   integer not null default 0,
  primary key (org_id, day)
);

create or replace function public.consume_ai_quota(p_org uuid, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.can_write(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.ai_usage (org_id, day, count) values (p_org, current_date, 1)
  on conflict (org_id, day) do update set count = public.ai_usage.count + 1
  returning count into v_count;
  if p_limit is not null and v_count > p_limit then
    raise exception 'ai_daily_limit' using errcode = 'P0001',
      hint = 'Se alcanzó el límite diario de análisis de la organización.';
  end if;
  return case when p_limit is null then null else p_limit - v_count end;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auditoría (trazabilidad de modificaciones)
-- ---------------------------------------------------------------------------
create table public.audit_logs (
  id           bigint generated always as identity primary key,
  org_id       uuid not null references public.organizations (id) on delete cascade,
  actor_id     uuid references auth.users (id) on delete set null,
  action       text not null check (char_length(action) <= 60),
  entity_type  text not null check (char_length(entity_type) <= 60),
  entity_id    text,
  summary      text check (char_length(summary) <= 300),
  changes      jsonb, -- {campo: [antes, después]}
  snapshot     jsonb, -- copia completa del registro eliminado
  metadata     jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index audit_logs_idx on public.audit_logs (org_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (org_id, entity_type, entity_id);

create or replace function public.audit_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new     jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_old     jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_row     jsonb := coalesce(v_new, v_old);
  v_org     uuid := (v_row ->> 'org_id')::uuid;
  v_id      text := coalesce(v_row ->> 'id', v_row ->> 'user_id');
  v_changes jsonb;
  v_summary text;
begin
  if tg_table_name = 'organizations' then
    v_org := (v_row ->> 'id')::uuid;
  end if;
  if not exists (select 1 from public.organizations where id = v_org) then
    return null; -- la organización se está eliminando
  end if;

  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(v_old -> k, v_new -> k))
      into v_changes
      from jsonb_object_keys(v_new) k
      where k not in ('updated_at', 'last_seen_at', 'alerts_refreshed_at')
        and (v_old -> k) is distinct from (v_new -> k);
    if v_changes is null then
      return null; -- sin cambios relevantes
    end if;
  end if;

  v_summary := left(coalesce(
    v_row ->> 'code' || coalesce(' · ' || (v_row ->> 'name'), ''),
    v_row ->> 'title',
    v_row ->> 'name',
    v_row ->> 'kind',
    v_row ->> 'email',
    v_row ->> 'role'
  ), 300);

  insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, summary, changes, snapshot)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, v_summary, v_changes,
          case when tg_op = 'DELETE' then v_old else null end);
  return null;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['organizations','memberships','invitations','species','establishments','animals',
                           'health_events','inspections','incidents','animal_notes','attachments','tasks',
                           'protocols','alert_rules']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_trigger()',
                   'audit_' || t, t);
  end loop;
end;
$$;

-- Cambios de estado de alertas (no el recálculo automático)
create trigger audit_alerts after update on public.alerts
  for each row when (old.status is distinct from new.status or old.assigned_to is distinct from new.assigned_to)
  execute function public.audit_trigger();

-- Eventos de aplicación (informe generado, análisis IA, exportación, QR…)
create or replace function public.log_event(p_org uuid, p_action text, p_entity_type text, p_entity_id text default null, p_metadata jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, metadata)
  values (p_org, auth.uid(), left(p_action, 60), left(p_entity_type, 60), p_entity_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

-- ===== supabase/migrations/20261211000005_rls.sql =====
-- =============================================================================
-- VETGUARD — Row Level Security, permisos y org_id inmutable
-- =============================================================================
-- Matriz de permisos (reflejada en src/lib/auth/permissions.ts)
--   viewer (Consulta) : lectura.
--   inspector         : + registra animales, inspecciones, actuaciones,
--                         observaciones, incidentes, fotos, tareas y alertas.
--   supervisor        : + establecimientos, especies, protocolos (borrador),
--                         correcciones y anulaciones, auditoría.
--   admin             : + equipo, organización, validación veterinaria de
--                         protocolos y reglas clínicas, eliminaciones.
-- Lo que NO se puede hacer en ningún rol: borrar actuaciones, inspecciones,
-- incidentes u observaciones (solo anular con motivo).
-- =============================================================================

create or replace function public.prevent_org_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.org_id is distinct from old.org_id then
    raise exception 'org_id_immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['memberships','invitations','species','establishments','animals','health_events',
                           'incidents','incident_updates','inspections','animal_notes','attachments','protocols',
                           'tasks','alert_rules','alerts','ai_analyses','audit_logs']
  loop
    execute format('create trigger %I before update on public.%I for each row execute function public.prevent_org_change()',
                   t || '_org_immutable', t);
  end loop;
end;
$$;

-- Un animal no cambia de identidad (organización/código interno) silenciosamente:
-- el código solo lo puede modificar un supervisor o administrador.
create or replace function public.animals_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.code is distinct from old.code and auth.uid() is not null and not public.can_manage(new.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if (new.archived_at is distinct from old.archived_at) and auth.uid() is not null and not public.can_manage(new.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger animals_guard before update on public.animals
  for each row execute function public.animals_guard();

-- Anular registros requiere rol de gestión.
create or replace function public.void_requires_manager()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.voided_at is not null and old.voided_at is null and auth.uid() is not null and not public.can_manage(new.org_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger health_events_void_guard before update on public.health_events
  for each row execute function public.void_requires_manager();
create trigger inspections_void_guard before update on public.inspections
  for each row execute function public.void_requires_manager();
create trigger animal_notes_void_guard before update on public.animal_notes
  for each row execute function public.void_requires_manager();

-- ---------------------------------------------------------------------------
-- RLS en todas las tablas
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','organizations','memberships','org_counters','invitations','species',
                           'establishments','animals','health_events','incidents','incident_updates','inspections',
                           'animal_notes','attachments','protocols','tasks','alert_rules','alerts','ai_analyses',
                           'ai_usage','audit_logs']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants (la RLS se aplica encima)
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon;
grant usage on schema public to anon, authenticated;

grant select, update on public.profiles to authenticated;
grant select, update, delete on public.organizations to authenticated;
grant select, update, delete on public.memberships to authenticated;
grant select, insert, delete on public.invitations to authenticated;
grant select, insert, update, delete on public.species to authenticated;
grant select, insert, update, delete on public.establishments to authenticated;
grant select, insert, update, delete on public.animals to authenticated;
grant select, insert, update on public.health_events to authenticated;          -- sin delete
grant select, insert, update on public.incidents to authenticated;              -- sin delete
grant select, insert on public.incident_updates to authenticated;               -- solo agregar
grant select, insert, update on public.inspections to authenticated;            -- sin delete
grant select, insert, update on public.animal_notes to authenticated;           -- sin delete
grant select, insert, update, delete on public.attachments to authenticated;
grant select, insert, update, delete on public.protocols to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, update on public.alert_rules to authenticated;
grant select, insert, update on public.alerts to authenticated;
grant select, insert on public.ai_analyses to authenticated;
grant select on public.ai_usage to authenticated;
grant select on public.audit_logs to authenticated;

grant execute on function
  public.is_org_member(uuid),
  public.has_org_role(uuid, public.org_role[]),
  public.can_write(uuid),
  public.can_manage(uuid),
  public.shares_org_with(uuid),
  public.accept_invitation(uuid),
  public.get_invitation(uuid),
  public.generate_protocol_tasks(uuid, integer),
  public.rotate_animal_qr(uuid),
  public.resolve_qr(uuid),
  public.refresh_alerts(uuid, boolean),
  public.consume_ai_quota(uuid, integer),
  public.log_event(uuid, text, text, text, jsonb)
to authenticated;

-- ---------------------------------------------------------------------------
-- Políticas
-- ---------------------------------------------------------------------------
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.shares_org_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy organizations_read on public.organizations for select to authenticated
  using (public.is_org_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_org_role(id, '{admin}')) with check (public.has_org_role(id, '{admin}'));
create policy organizations_delete on public.organizations for delete to authenticated
  using (public.has_org_role(id, '{admin}'));

create policy memberships_read on public.memberships for select to authenticated
  using (public.is_org_member(org_id));
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_org_role(org_id, '{admin}')) with check (public.has_org_role(org_id, '{admin}'));
create policy memberships_delete on public.memberships for delete to authenticated
  using (user_id = auth.uid() or public.has_org_role(org_id, '{admin}'));

create policy invitations_read on public.invitations for select to authenticated
  using (public.has_org_role(org_id, '{admin}'));
create policy invitations_insert on public.invitations for insert to authenticated
  with check (public.has_org_role(org_id, '{admin}') and invited_by = auth.uid());
create policy invitations_delete on public.invitations for delete to authenticated
  using (public.has_org_role(org_id, '{admin}'));

-- species
create policy species_read on public.species for select to authenticated using (public.is_org_member(org_id));
create policy species_insert on public.species for insert to authenticated with check (public.can_manage(org_id) and not is_system);
create policy species_update on public.species for update to authenticated
  using (public.can_manage(org_id)) with check (public.can_manage(org_id));
create policy species_delete on public.species for delete to authenticated
  using (public.has_org_role(org_id, '{admin}') and not is_system);

-- establishments
create policy establishments_read on public.establishments for select to authenticated using (public.is_org_member(org_id));
create policy establishments_insert on public.establishments for insert to authenticated with check (public.can_manage(org_id));
create policy establishments_update on public.establishments for update to authenticated
  using (public.can_manage(org_id)) with check (public.can_manage(org_id));
create policy establishments_delete on public.establishments for delete to authenticated
  using (public.has_org_role(org_id, '{admin}'));

-- animals
create policy animals_read on public.animals for select to authenticated using (public.is_org_member(org_id));
create policy animals_insert on public.animals for insert to authenticated with check (public.can_write(org_id));
create policy animals_update on public.animals for update to authenticated
  using (public.can_write(org_id)) with check (public.can_write(org_id));
create policy animals_delete on public.animals for delete to authenticated
  using (public.has_org_role(org_id, '{admin}'));

-- health_events
create policy health_events_read on public.health_events for select to authenticated using (public.is_org_member(org_id));
create policy health_events_insert on public.health_events for insert to authenticated
  with check (public.can_write(org_id) and created_by = auth.uid() and voided_at is null);
create policy health_events_update on public.health_events for update to authenticated
  using (public.can_manage(org_id)) with check (public.can_manage(org_id));

-- incidents
create policy incidents_read on public.incidents for select to authenticated using (public.is_org_member(org_id));
create policy incidents_insert on public.incidents for insert to authenticated
  with check (public.can_write(org_id) and created_by = auth.uid());
create policy incidents_update on public.incidents for update to authenticated
  using (public.can_write(org_id)) with check (public.can_write(org_id));

create policy incident_updates_read on public.incident_updates for select to authenticated using (public.is_org_member(org_id));
create policy incident_updates_insert on public.incident_updates for insert to authenticated
  with check (public.can_write(org_id) and author_id = auth.uid());

-- inspections (el inspector puede completar su propia inspección durante 24 h)
create policy inspections_read on public.inspections for select to authenticated using (public.is_org_member(org_id));
create policy inspections_insert on public.inspections for insert to authenticated
  with check (public.can_write(org_id) and inspector_id = auth.uid() and voided_at is null);
create policy inspections_update on public.inspections for update to authenticated
  using (public.can_manage(org_id) or (public.can_write(org_id) and inspector_id = auth.uid() and created_at > now() - interval '24 hours'))
  with check (public.can_write(org_id));

-- animal_notes
create policy animal_notes_read on public.animal_notes for select to authenticated using (public.is_org_member(org_id));
create policy animal_notes_insert on public.animal_notes for insert to authenticated
  with check (public.can_write(org_id) and author_id = auth.uid() and voided_at is null);
create policy animal_notes_update on public.animal_notes for update to authenticated
  using (public.can_manage(org_id)) with check (public.can_manage(org_id));

-- attachments
create policy attachments_read on public.attachments for select to authenticated using (public.is_org_member(org_id));
create policy attachments_insert on public.attachments for insert to authenticated
  with check (public.can_write(org_id) and uploaded_by = auth.uid());
create policy attachments_update on public.attachments for update to authenticated
  using (public.can_manage(org_id) or uploaded_by = auth.uid()) with check (public.can_write(org_id));
create policy attachments_delete on public.attachments for delete to authenticated
  using (public.can_manage(org_id));

-- protocols (borradores: supervisor/admin; validación: admin — ver trigger)
create policy protocols_read on public.protocols for select to authenticated using (public.is_org_member(org_id));
create policy protocols_insert on public.protocols for insert to authenticated with check (public.can_manage(org_id));
create policy protocols_update on public.protocols for update to authenticated
  using (public.can_manage(org_id)) with check (public.can_manage(org_id));
create policy protocols_delete on public.protocols for delete to authenticated
  using (public.has_org_role(org_id, '{admin}') and status <> 'validated');

-- tasks
create policy tasks_read on public.tasks for select to authenticated using (public.is_org_member(org_id));
create policy tasks_insert on public.tasks for insert to authenticated with check (public.can_write(org_id));
create policy tasks_update on public.tasks for update to authenticated
  using (public.can_write(org_id)) with check (public.can_write(org_id));
create policy tasks_delete on public.tasks for delete to authenticated using (public.can_manage(org_id));

-- alert rules (solo administrador)
create policy alert_rules_read on public.alert_rules for select to authenticated using (public.is_org_member(org_id));
create policy alert_rules_update on public.alert_rules for update to authenticated
  using (public.has_org_role(org_id, '{admin}')) with check (public.has_org_role(org_id, '{admin}'));

-- alerts
create policy alerts_read on public.alerts for select to authenticated using (public.is_org_member(org_id));
create policy alerts_insert on public.alerts for insert to authenticated
  with check (public.can_write(org_id) and rule_key = 'manual' and created_by = auth.uid());
create policy alerts_update on public.alerts for update to authenticated
  using (public.can_write(org_id)) with check (public.can_write(org_id));

-- ai
create policy ai_analyses_read on public.ai_analyses for select to authenticated using (public.is_org_member(org_id));
create policy ai_analyses_insert on public.ai_analyses for insert to authenticated
  with check (public.can_write(org_id) and created_by = auth.uid());
create policy ai_usage_read on public.ai_usage for select to authenticated using (public.is_org_member(org_id));

-- audit
create policy audit_logs_read on public.audit_logs for select to authenticated using (public.can_manage(org_id));

-- ===== supabase/migrations/20261211000006_org_storage.sql =====
-- =============================================================================
-- VETGUARD — Alta de organizaciones y almacenamiento de archivos
-- =============================================================================

create or replace function public.seed_species(p_org uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.species (org_id, code, name, icon, is_system) values
    (p_org, 'equine', 'Equino (caballo)', 'horse', true),
    (p_org, 'bovine', 'Bovino', 'cow', true),
    (p_org, 'canine', 'Canino (perro)', 'dog', true),
    (p_org, 'feline', 'Felino (gato)', 'cat', true),
    (p_org, 'ovine', 'Ovino (oveja)', 'sheep', true),
    (p_org, 'caprine', 'Caprino (cabra)', 'goat', true)
  on conflict (org_id, code) do nothing;
$$;

-- El usuario que crea la organización queda como Administrador.
create or replace function public.create_organization(p_name text, p_slug text, p_kind text default null, p_region text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org  uuid;
  v_owned integer;
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select count(*) into v_owned from public.organizations where created_by = v_user and not is_demo;
  if v_owned >= 20 then
    raise exception 'org_limit' using errcode = 'P0001';
  end if;

  insert into public.organizations (name, slug, kind, region, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), nullif(btrim(p_kind), ''), nullif(btrim(p_region), ''), v_user)
  returning id into v_org;

  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'admin');
  perform public.seed_species(v_org);
  perform public.seed_alert_rules(v_org);
  return v_org;
end;
$$;

grant execute on function public.create_organization(text, text, text, text) to authenticated;

-- Vincular un análisis de IA con el incidente creado a partir de él.
grant update (incident_id) on public.ai_analyses to authenticated;
create policy ai_analyses_update on public.ai_analyses for update to authenticated
  using (public.can_write(org_id)) with check (public.can_write(org_id));

-- ---------------------------------------------------------------------------
-- Supabase Storage: bucket privado, una carpeta por organización.
--   <org_id>/animals/<animal_id>/<archivo>
-- Se omite si el esquema storage no existe (tests sobre Postgres puro).
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects no existe: se omiten las políticas de Storage.';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('vetguard', 'vetguard', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  execute $p$
    create policy vetguard_files_read on storage.objects for select to authenticated
      using (bucket_id = 'vetguard' and public.is_org_member(((storage.foldername(name))[1])::uuid))
  $p$;
  execute $p$
    create policy vetguard_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'vetguard' and public.can_write(((storage.foldername(name))[1])::uuid))
  $p$;
  execute $p$
    create policy vetguard_files_delete on storage.objects for delete to authenticated
      using (bucket_id = 'vetguard' and public.can_manage(((storage.foldername(name))[1])::uuid))
  $p$;
end;
$$;

-- ===== supabase/migrations/20261211000007_demo.sql =====
-- =============================================================================
-- VETGUARD — Organización de demostración
-- =============================================================================
-- TODOS LOS DATOS SON FICTICIOS. Nombres, establecimientos, coordenadas,
-- profesionales y matrículas fueron inventados para mostrar el sistema.
-- La organización queda marcada con is_demo = true y la interfaz lo indica.
-- =============================================================================

create or replace function public.create_demo_organization()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org  uuid;
  v_est  uuid[];
  v_sp   jsonb := '{}'::jsonb;
  v_animal uuid;
  v_animals uuid[] := '{}';
  v_i    integer;
  v_kind text;
  v_species text;
  v_name text;
  v_breed text;
  v_est_id uuid;
  v_inc  uuid;
  v_proto uuid;
  v_names_horse text[] := array['Lucero', 'Tormenta', 'Pampero', 'Canela', 'Moro', 'Brisa', 'Gaucho', 'Estrella'];
  v_names_cow   text[] := array['Margarita', 'Pinta', 'Rosilla', 'Manchada', 'Clavel', 'Negra', 'Aurora', 'Paloma', 'Tero', 'Colorada', 'Bonita', 'Luna', 'Brava', 'Mora'];
  v_names_dog   text[] := array['Firulais', 'Tobi', 'Negrita', 'Rocco', 'Lola', 'Pancho'];
  v_names_cat   text[] := array['Michi', 'Pelusa', 'Simón', 'Nina'];
  v_names_small text[] := array['Copito', 'Lana', 'Chiva', 'Rulo'];
begin
  if v_user is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if exists (select 1 from public.organizations o join public.memberships m on m.org_id = o.id
             where o.is_demo and m.user_id = v_user) then
    raise exception 'demo_exists' using errcode = 'P0001';
  end if;

  insert into public.organizations (name, slug, kind, region, is_demo, created_by)
  values ('Demostración VETGUARD (ficticia)', 'demo-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
          'Dependencia sanitaria', 'Región ficticia de demostración', true, v_user)
  returning id into v_org;
  insert into public.memberships (org_id, user_id, role) values (v_org, v_user, 'admin');
  perform public.seed_species(v_org);
  perform public.seed_alert_rules(v_org);

  select jsonb_object_agg(code, id) into v_sp from public.species where org_id = v_org;

  -- Establecimientos ficticios
  with ins as (
    insert into public.establishments (org_id, name, kind, address, locality, zone, latitude, longitude, responsible_name, registry_number, notes)
    values
      (v_org, 'Estancia La Ficticia (DEMO)', 'campo', 'Ruta Provincial 00 km 12', 'Villa Ejemplo', 'Zona Norte', -34.452100, -59.432700, 'Responsable Ficticio 1', 'DEMO-0001', 'Datos ficticios de demostración.'),
      (v_org, 'Haras El Ejemplo (DEMO)', 'haras', 'Camino Vecinal s/n', 'Pueblo Muestra', 'Zona Norte', -34.501300, -59.301900, 'Responsable Ficticio 2', 'DEMO-0002', 'Datos ficticios de demostración.'),
      (v_org, 'Tambo San Ensayo (DEMO)', 'tambo', 'Paraje Los Prototipos', 'Colonia Prueba', 'Zona Sur', -35.102400, -59.812600, 'Responsable Ficticio 3', 'DEMO-0003', 'Datos ficticios de demostración.'),
      (v_org, 'Refugio Municipal Demo', 'refugio', 'Calle Imaginaria 123', 'Ciudad Modelo', 'Zona Urbana', -34.921500, -57.954500, 'Responsable Ficticio 4', null, 'Datos ficticios de demostración.')
    returning id
  )
  select array_agg(id) into v_est from ins;

  -- Animales ficticios
  for v_i in 1..36 loop
    if v_i <= 8 then
      v_species := 'equine'; v_name := v_names_horse[v_i]; v_breed := (array['Criollo', 'Cuarto de Milla', 'Silla Argentino', 'Árabe'])[1 + v_i % 4]; v_est_id := v_est[1 + v_i % 2];
    elsif v_i <= 22 then
      v_species := 'bovine'; v_name := v_names_cow[v_i - 8]; v_breed := (array['Holando Argentino', 'Aberdeen Angus', 'Hereford', 'Jersey'])[1 + v_i % 4]; v_est_id := case when v_i % 3 = 0 then v_est[1] else v_est[3] end;
    elsif v_i <= 28 then
      v_species := 'canine'; v_name := v_names_dog[v_i - 22]; v_breed := (array['Mestizo', 'Ovejero Alemán', 'Labrador', 'Mestizo'])[1 + v_i % 4]; v_est_id := v_est[4];
    elsif v_i <= 32 then
      v_species := 'feline'; v_name := v_names_cat[v_i - 28]; v_breed := 'Común europeo'; v_est_id := v_est[4];
    elsif v_i <= 34 then
      v_species := 'ovine'; v_name := v_names_small[v_i - 32]; v_breed := 'Corriedale'; v_est_id := v_est[1];
    else
      v_species := 'caprine'; v_name := v_names_small[v_i - 32]; v_breed := 'Criolla'; v_est_id := v_est[1];
    end if;

    insert into public.animals (org_id, name, species_id, breed, sex, birth_date, birth_date_estimated, color, markings,
                                tag_number, microchip, establishment_id, location_detail, health_status, responsible_id, notes)
    values (v_org, v_name, (v_sp ->> v_species)::uuid, v_breed,
            case when v_i % 2 = 0 then 'female'::public.animal_sex else 'male'::public.animal_sex end,
            current_date - (200 + (v_i * 137) % 3200), v_i % 5 = 0,
            (array['Zaino', 'Overo', 'Negro', 'Colorado', 'Tostado', 'Blanco', 'Atigrado'])[1 + v_i % 7],
            case when v_i % 4 = 0 then 'Estrella en la frente (dato ficticio)' else null end,
            case when v_species in ('bovine', 'ovine', 'caprine') then 'DEMO-' || lpad(v_i::text, 5, '0') else null end,
            case when v_species in ('equine', 'canine', 'feline') then '999000' || lpad((100000 + v_i)::text, 9, '0') else null end,
            v_est_id,
            case when v_species = 'bovine' then 'Potrero ' || (1 + v_i % 4) when v_species = 'equine' then 'Box ' || v_i else null end,
            case when v_i in (3, 15) then 'observation'::public.health_status when v_i = 5 then 'treatment'::public.health_status when v_i = 24 then 'sick'::public.health_status else 'healthy'::public.health_status end,
            v_user,
            'Animal ficticio creado para la demostración.')
    returning id into v_animal;
    v_animals := v_animals || v_animal;

    -- Vacunación (algunas con próxima fecha vencida o cercana → tareas y alertas)
    insert into public.health_events (org_id, animal_id, kind, event_date, product, dose, route, batch, prescribed_by, administered_by, next_due_date, notes, created_by)
    values (v_org, v_animal, 'vaccination', current_date - (30 + (v_i * 53) % 330),
            case v_species when 'canine' then 'Vacuna antirrábica (DEMO)' when 'feline' then 'Vacuna antirrábica (DEMO)'
                           when 'equine' then 'Vacuna influenza equina (DEMO)' else 'Vacuna clostridial (DEMO)' end,
            'Según indicación profesional', 'Subcutánea', 'L-DEMO-' || (100 + v_i),
            'Dra. Profesional Ficticia (DEMO)', 'Inspector de demostración',
            current_date + ((v_i * 29) % 40) - 6,
            'Registro ficticio.', v_user);

    if v_i % 2 = 0 then
      insert into public.health_events (org_id, animal_id, kind, event_date, product, dose, route, prescribed_by, administered_by, next_due_date, notes, created_by)
      values (v_org, v_animal, 'deworming', current_date - (20 + (v_i * 41) % 120), 'Antiparasitario (DEMO)', 'Según indicación profesional', 'Oral',
              'Dra. Profesional Ficticia (DEMO)', 'Inspector de demostración', current_date + ((v_i * 17) % 30) - 3, 'Registro ficticio.', v_user);
    end if;

    -- Inspecciones históricas (para comparar y ver tendencias)
    insert into public.inspections (org_id, kind, performed_at, inspector_id, animal_id, body_condition, behavior, feeding, general_state, observations, actions_taken, clinical_signs)
    values
      (v_org, 'individual', now() - make_interval(days => 60 + v_i % 20), v_user, v_animal,
       least(5, greatest(1, 3 + ((v_i % 5) - 2) * 0.5)), 'normal', 'normal', 'good', 'Inspección de rutina (ficticia).', 'Ninguna.', '{}'),
      (v_org, 'individual', now() - make_interval(days => 5 + v_i % 20), v_user, v_animal,
       least(5, greatest(1, 3 + ((v_i % 5) - 2) * 0.5 - case when v_i in (3, 5, 15, 24) then 1 else 0 end)),
       case when v_i in (5, 24) then 'apathetic' else 'normal' end,
       case when v_i in (5, 24) then 'reduced' else 'normal' end,
       case when v_i = 24 then 'poor' when v_i in (3, 5, 15) then 'fair' else 'good' end,
       case when v_i in (3, 5, 15, 24) then 'Se observan cambios respecto de la inspección anterior (ficticio).' else 'Sin novedades (ficticio).' end,
       case when v_i in (5, 24) then 'Se notificó al veterinario (ficticio).' else 'Ninguna.' end,
       case when v_i = 24 then array['decaimiento', 'falta de apetito'] when v_i = 5 then array['cojera'] else '{}'::text[] end);
  end loop;

  -- Observaciones
  insert into public.animal_notes (org_id, animal_id, body, is_concern, author_id) values
    (v_org, v_animals[3], 'Pasa más tiempo echado que el resto del grupo (observación ficticia).', true, v_user),
    (v_org, v_animals[3], 'Se mantiene en observación; come con normalidad (ficticio).', false, v_user),
    (v_org, v_animals[24], 'Decaído desde ayer, rechaza parte del alimento (ficticio).', true, v_user),
    (v_org, v_animals[24], 'Continúa decaído por la mañana (ficticio).', true, v_user),
    (v_org, v_animals[10], 'Buen estado general (ficticio).', false, v_user);

  -- Incidentes / casos ficticios
  insert into public.incidents (org_id, title, description, animal_id, signs, severity, status, vet_notified, vet_name, occurred_at, source, created_by)
  values (v_org, 'Cojera en miembro anterior izquierdo', 'Caballo adulto con cojera marcada y lesión visible en el casco (caso ficticio).',
          v_animals[5], array['cojera', 'lesión en casco', 'dificultad para caminar'], 'high', 'monitoring', true,
          'Dra. Profesional Ficticia (DEMO)', now() - interval '4 days', 'manual', v_user)
  returning id into v_inc;
  insert into public.incident_updates (org_id, incident_id, body, author_id) values
    (v_org, v_inc, 'Se dio aviso a la veterinaria y se restringió el movimiento del animal según su indicación (ficticio).', v_user);
  insert into public.health_events (org_id, animal_id, kind, event_date, product, dose, prescribed_by, administered_by, next_due_date, notes, incident_id, created_by)
  values (v_org, v_animals[5], 'treatment', current_date - 3, 'Tratamiento indicado por la veterinaria (DEMO)', 'Según receta', 'Dra. Profesional Ficticia (DEMO)',
          'Inspector de demostración', current_date + 1, 'Registro ficticio de un tratamiento indicado por profesional.', v_inc, v_user);

  insert into public.incidents (org_id, title, description, establishment_id, species_id, affected_count, signs, severity, status, suspected_outbreak, occurred_at, source, created_by)
  values (v_org, 'Diarrea en varios terneros del tambo', 'Se observan 4 terneros con diarrea en la misma semana (caso ficticio).',
          v_est[3], (v_sp ->> 'bovine')::uuid, 4, array['diarrea', 'deshidratación leve'], 'high', 'open', true,
          now() - interval '2 days', 'manual', v_user);

  insert into public.incidents (org_id, title, description, animal_id, signs, severity, status, occurred_at, source, created_by)
  values
    (v_org, 'Decaimiento y falta de apetito', 'Perro del refugio decaído (caso ficticio).', v_animals[24], array['decaimiento', 'falta de apetito'], 'moderate', 'open', now() - interval '9 days', 'inspection', v_user),
    (v_org, 'Herida superficial en miembro', 'Herida por alambrado, ya cicatrizada (caso ficticio).', v_animals[12], array['herida superficial'], 'low', 'resolved', now() - interval '40 days', 'manual', v_user),
    (v_org, 'Tos aislada', 'Tos ocasional que remitió (caso ficticio).', v_animals[3], array['tos'], 'low', 'closed', now() - interval '25 days', 'manual', v_user),
    (v_org, 'Revisión de pezuñas', 'Leve crecimiento de pezuñas (caso ficticio).', v_animals[3], array['pezuñas largas'], 'low', 'resolved', now() - interval '12 days', 'manual', v_user);

  -- Protocolos: uno validado (validación ficticia) y uno en borrador
  insert into public.protocols (org_id, name, species_id, kind, description, product_hint, min_age_days, interval_days, context, status, validated_by_name, validated_license, validated_at)
  values (v_org, 'Vacunación antirrábica anual (DEMO)', (v_sp ->> 'canine')::uuid, 'vaccination',
          'Protocolo ficticio para mostrar el flujo de validación.', 'Vacuna antirrábica indicada por el profesional', 90, 365,
          'Demostración', 'validated', 'Dra. Profesional Ficticia (DEMO)', 'MP 0000-DEMO', now())
  returning id into v_proto;
  insert into public.protocols (org_id, name, species_id, kind, description, min_age_days, interval_days, context, status)
  values (v_org, 'Control veterinario semestral de equinos (borrador DEMO)', (v_sp ->> 'equine')::uuid, 'vet_control',
          'Borrador ficticio: requiere validación de un profesional veterinario antes de generar tareas.', 365, 180, 'Demostración', 'draft');

  -- Tareas manuales
  insert into public.tasks (org_id, kind, title, description, due_date, establishment_id, priority, assigned_to) values
    (v_org, 'inspection', 'Inspección de bioseguridad del tambo (DEMO)', 'Recorrer instalaciones con la lista de verificación.', current_date + 2, v_est[3], 'high', v_user),
    (v_org, 'vet_control', 'Visita veterinaria al haras (DEMO)', 'Control general programado (ficticio).', current_date + 6, v_est[2], 'normal', v_user),
    (v_org, 'reminder', 'Reponer guantes y desinfectante (DEMO)', null, current_date - 2, v_est[4], 'normal', v_user);

  perform public.refresh_alerts(v_org, true);
  return v_org;
end;
$$;

grant execute on function public.create_demo_organization() to authenticated;

-- ===== supabase/migrations/20261211000008_dashboard.sql =====
-- =============================================================================
-- VETGUARD · Resúmenes agregados para panel, estadísticas y mapa.
-- Funciones SECURITY INVOKER: respetan RLS (cada usuario solo agrega lo que
-- puede leer). Se calculan en la base para escalar a miles de animales sin
-- transferir filas al servidor de la aplicación.
-- =============================================================================

create or replace function public.dashboard_summary(p_org uuid, p_today date default current_date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  with a as (
    select id, species_id, health_status, establishment_id
    from public.animals
    where org_id = p_org and archived_at is null
  ),
  live as (
    select * from a where health_status not in ('deceased', 'transferred')
  ),
  t as (
    select kind, due_date from public.tasks where org_id = p_org and status = 'pending'
  ),
  weeks as (
    select generate_series(
      date_trunc('week', p_today::timestamp)::date - 77,
      date_trunc('week', p_today::timestamp)::date,
      interval '7 days'
    )::date as week
  )
  select jsonb_build_object(
    'animals_total', (select count(*) from live),
    'animals_registered', (select count(*) from a),
    'follow_up', (select count(*) from live where health_status in ('observation', 'sick', 'treatment', 'isolation')),
    'by_species', coalesce((
      select jsonb_agg(jsonb_build_object('species_id', s.id, 'name', s.name, 'count', x.n) order by x.n desc)
      from (select species_id, count(*) n from live group by species_id) x
      join public.species s on s.id = x.species_id
    ), '[]'::jsonb),
    'by_status', coalesce((
      select jsonb_object_agg(health_status, n) from (select health_status, count(*) n from a group by health_status) x
    ), '{}'::jsonb),
    'incidents_active', (select count(*) from public.incidents where org_id = p_org and status in ('open', 'monitoring')),
    'incidents_critical', (select count(*) from public.incidents where org_id = p_org and status in ('open', 'monitoring') and severity in ('high', 'critical')),
    'outbreaks_suspected', (select count(*) from public.incidents where org_id = p_org and status in ('open', 'monitoring') and suspected_outbreak),
    'alerts', coalesce((
      select jsonb_object_agg(severity, n) from (
        select severity, count(*) n from public.alerts where org_id = p_org and status in ('open', 'acknowledged') group by severity
      ) x
    ), '{}'::jsonb),
    'inspections_30d', (select count(*) from public.inspections where org_id = p_org and voided_at is null and performed_at >= p_today - 30),
    'inspections_month', (select count(*) from public.inspections where org_id = p_org and voided_at is null and performed_at >= date_trunc('month', p_today::timestamp)),
    'vaccinations_upcoming', (select count(*) from t where kind = 'vaccination' and due_date between p_today and p_today + 30),
    'vaccinations_overdue', (select count(*) from t where kind = 'vaccination' and due_date < p_today),
    'dewormings_pending', (select count(*) from t where kind = 'deworming' and due_date <= p_today + 30),
    'tasks_overdue', (select count(*) from t where due_date < p_today),
    'tasks_today', (select count(*) from t where due_date = p_today),
    'activity', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week', w.week,
        'inspections', (select count(*) from public.inspections i where i.org_id = p_org and i.voided_at is null and i.performed_at >= w.week and i.performed_at < w.week + 7),
        'incidents', (select count(*) from public.incidents n where n.org_id = p_org and n.occurred_at >= w.week and n.occurred_at < w.week + 7)
      ) order by w.week)
      from weeks w
    ), '[]'::jsonb)
  ) into v;
  return v;
end;
$$;

grant execute on function public.dashboard_summary(uuid, date) to authenticated;

-- Indicadores por establecimiento (listado, mapa sanitario e informes).
create or replace function public.establishment_stats(p_org uuid)
returns table (
  establishment_id uuid,
  animals bigint,
  follow_up bigint,
  active_incidents bigint,
  outbreaks bigint,
  last_inspection timestamptz,
  inspections_30d bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select e.id,
    (select count(*) from public.animals a where a.org_id = p_org and a.establishment_id = e.id and a.archived_at is null),
    (select count(*) from public.animals a where a.org_id = p_org and a.establishment_id = e.id and a.archived_at is null
       and a.health_status in ('observation', 'sick', 'treatment', 'isolation')),
    (select count(*) from public.incidents i where i.org_id = p_org and i.establishment_id = e.id and i.status in ('open', 'monitoring')),
    (select count(*) from public.incidents i where i.org_id = p_org and i.establishment_id = e.id and i.status in ('open', 'monitoring') and i.suspected_outbreak),
    (select max(performed_at) from public.inspections n where n.org_id = p_org and n.establishment_id = e.id and n.voided_at is null),
    (select count(*) from public.inspections n where n.org_id = p_org and n.establishment_id = e.id and n.voided_at is null and n.performed_at >= now() - interval '30 days')
  from public.establishments e
  where e.org_id = p_org;
$$;

grant execute on function public.establishment_stats(uuid) to authenticated;

-- ===== supabase/migrations/20261211000009_statistics.sql =====
-- =============================================================================
-- VETGUARD · Estadísticas y tendencias (SECURITY INVOKER: respeta RLS).
-- =============================================================================

create or replace function public.statistics_summary(p_org uuid, p_from date, p_to date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not public.is_org_member(p_org) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_to < p_from or p_to - p_from > 3660 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;

  with live as (
    select id, species_id, establishment_id, health_status
    from public.animals
    where org_id = p_org and archived_at is null and health_status not in ('deceased', 'transferred')
  ),
  inc as (
    select * from public.incidents
    where org_id = p_org and status <> 'dismissed'
      and occurred_at >= p_from and occurred_at < p_to + 1
  ),
  insp as (
    select * from public.inspections
    where org_id = p_org and voided_at is null
      and performed_at >= p_from and performed_at < p_to + 1
  ),
  months as (
    select generate_series(date_trunc('month', p_from::timestamp), date_trunc('month', p_to::timestamp), interval '1 month')::date as m
  )
  select jsonb_build_object(
    'species', coalesce((
      select jsonb_agg(jsonb_build_object(
        'species_id', s.id,
        'name', s.name,
        'animals', (select count(*) from live l where l.species_id = s.id),
        'follow_up', (select count(*) from live l where l.species_id = s.id and l.health_status in ('observation', 'sick', 'treatment', 'isolation')),
        'incidents', (select count(*) from inc i where i.species_id = s.id),
        'inspections', (select count(*) from insp i where i.species_id = s.id),
        'vaccinated_365', (
          select count(distinct h.animal_id) from public.health_events h join live l on l.id = h.animal_id
          where h.org_id = p_org and l.species_id = s.id and h.kind = 'vaccination' and h.voided_at is null and h.event_date > p_to - 365
        ),
        'dewormed_180', (
          select count(distinct h.animal_id) from public.health_events h join live l on l.id = h.animal_id
          where h.org_id = p_org and l.species_id = s.id and h.kind = 'deworming' and h.voided_at is null and h.event_date > p_to - 180
        )
      ) order by s.name)
      from public.species s
      where s.org_id = p_org and (s.active or exists (select 1 from live l where l.species_id = s.id))
    ), '[]'::jsonb),
    'monthly', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', mo.m,
        'incidents', (select count(*) from inc i where date_trunc('month', i.occurred_at)::date = mo.m),
        'severe', (select count(*) from inc i where date_trunc('month', i.occurred_at)::date = mo.m and i.severity in ('high', 'critical')),
        'inspections', (select count(*) from insp i where date_trunc('month', i.performed_at)::date = mo.m)
      ) order by mo.m)
      from months mo
    ), '[]'::jsonb),
    'severity', coalesce((select jsonb_object_agg(severity, n) from (select severity, count(*) n from inc group by severity) x), '{}'::jsonb),
    'top_signs', coalesce((
      select jsonb_agg(jsonb_build_object('sign', sign, 'count', n) order by n desc, sign)
      from (
        select sign, count(*) n from (
          select unnest(signs) sign from inc
          union all
          select unnest(clinical_signs) from insp
        ) u group by sign order by n desc, sign limit 12
      ) x
    ), '[]'::jsonb),
    'recurrent_animals', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'incidents', x.n, 'last', x.last) order by x.n desc, x.last desc)
      from (
        select animal_id, count(*) n, max(occurred_at) last from inc where animal_id is not null group by animal_id having count(*) >= 2 order by count(*) desc limit 15
      ) x join public.animals a on a.id = x.animal_id
    ), '[]'::jsonb),
    'by_establishment', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'zone', e.zone, 'incidents', x.n, 'outbreaks', x.o) order by x.n desc)
      from (
        select establishment_id, count(*) n, count(*) filter (where suspected_outbreak) o from inc where establishment_id is not null group by establishment_id
      ) x join public.establishments e on e.id = x.establishment_id
    ), '[]'::jsonb),
    'outbreaks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'code', i.code, 'title', i.title, 'occurred_at', i.occurred_at, 'status', i.status,
        'affected', i.affected_count, 'establishment', e.name, 'zoonotic', i.zoonotic_suspicion, 'vet_notified', i.vet_notified
      ) order by i.occurred_at desc)
      from inc i left join public.establishments e on e.id = i.establishment_id
      where i.suspected_outbreak
    ), '[]'::jsonb),
    'by_inspector', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', inspector_id, 'count', n) order by n desc)
      from (select inspector_id, count(*) n from insp where inspector_id is not null group by inspector_id) x
    ), '[]'::jsonb),
    'resolution_days', (
      select round(avg(extract(epoch from (resolved_at - occurred_at)) / 86400)::numeric, 1)
      from inc where resolved_at is not null
    ),
    'totals', jsonb_build_object(
      'incidents', (select count(*) from inc),
      'inspections', (select count(*) from insp),
      'animals', (select count(*) from live),
      'health_events', (select count(*) from public.health_events h where h.org_id = p_org and h.voided_at is null and h.event_date between p_from and p_to)
    )
  ) into v;
  return v;
end;
$$;

grant execute on function public.statistics_summary(uuid, date, date) to authenticated;
