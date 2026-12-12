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
