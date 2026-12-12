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
