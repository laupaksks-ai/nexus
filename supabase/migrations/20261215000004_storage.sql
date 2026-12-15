-- =============================================================================
-- NEXUS REPAIR 2.0 — 0004 Storage
-- Bucket PRIVADO "nexus". Rutas: <tenant_id>/repairs/<order_id>/<archivo>
-- El primer segmento de la ruta es el tenant: las políticas lo validan contra
-- los permisos del usuario. Las descargas se hacen con URLs firmadas cortas.
-- (Se omite en un Postgres sin el esquema storage de Supabase, p. ej. tests.)
-- =============================================================================

do $migration$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects no existe: se omite la configuración de Storage';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('nexus', 'nexus', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  execute $p$
    create policy nexus_read on storage.objects for select to authenticated
    using (bucket_id = 'nexus' and (storage.foldername(name))[1] in (select t::text from public.my_tenants('repairs:read') t))
  $p$;
  execute $p$
    create policy nexus_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'nexus' and (storage.foldername(name))[1] in (select t::text from public.my_writable_tenants('repairs:write') t))
  $p$;
  execute $p$
    create policy nexus_delete on storage.objects for delete to authenticated
    using (bucket_id = 'nexus' and (storage.foldername(name))[1] in (select t::text from public.my_writable_tenants('repairs:write') t))
  $p$;
end
$migration$;
