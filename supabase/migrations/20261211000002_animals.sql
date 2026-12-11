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
