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
