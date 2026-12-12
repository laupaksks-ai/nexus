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
