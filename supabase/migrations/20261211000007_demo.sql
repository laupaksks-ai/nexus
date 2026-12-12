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
