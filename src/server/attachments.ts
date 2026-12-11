import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { BUCKET, MAX_UPLOAD_BYTES, sniffMime, storagePath } from "@/server/storage";

export type EntityType = "animal" | "inspection" | "incident" | "health_event";
const TABLE: Record<EntityType, string> = { animal: "animals", inspection: "inspections", incident: "incidents", health_event: "health_events" };

/** Verifica que la entidad exista en la organización y devuelve el animal asociado (si hay). */
export async function resolveEntity(ctx: OrgContext, entityType: EntityType, entityId: string): Promise<{ animalId: string | null }> {
  const cols = entityType === "animal" ? "id, archived_at" : "id, animal_id";
  const { data, error } = await ctx.supabase.from(TABLE[entityType]).select(cols).eq("org_id", ctx.org.id).eq("id", entityId).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError("El registro al que querés adjuntar no existe.", 404);
  const row = data as unknown as { id: string; animal_id?: string | null };
  return { animalId: entityType === "animal" ? row.id : (row.animal_id ?? null) };
}

/** Sube un archivo validado al bucket privado y registra el adjunto. */
export async function storeAttachment(
  ctx: OrgContext,
  opts: { entityType: EntityType; entityId: string; file: File; caption?: string | null; clientUuid?: string | null },
): Promise<{ id: string; path: string; duplicate: boolean }> {
  const { entityType, entityId, file } = opts;
  if (opts.clientUuid) {
    const { data: existing } = await ctx.supabase.from("attachments").select("id, storage_path").eq("org_id", ctx.org.id).eq("client_uuid", opts.clientUuid).maybeSingle();
    if (existing) return { id: existing.id, path: existing.storage_path, duplicate: true };
  }
  if (file.size <= 0) throw new AppError("El archivo está vacío.");
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError("El archivo supera los 8 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = sniffMime(bytes);
  if (!mime) throw new AppError("Formato no admitido. Usá JPG, PNG, WebP o PDF.");
  const { animalId } = await resolveEntity(ctx, entityType, entityId);
  const path = storagePath(ctx.org.id, entityType, entityId, mime);
  const up = await ctx.supabase.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
  if (up.error) {
    console.error("[vetguard] storage upload", up.error.message);
    throw new AppError("No se pudo guardar el archivo. Verificá que el bucket de Storage esté configurado.", 502);
  }
  const name = (file.name || "archivo").replace(/[^\w.\- ()áéíóúñÁÉÍÓÚÑ]/g, "_").slice(0, 200);
  const { data, error } = await ctx.supabase
    .from("attachments")
    .insert({
      org_id: ctx.org.id,
      animal_id: animalId,
      entity_type: entityType,
      entity_id: entityId,
      storage_path: path,
      file_name: name,
      mime_type: mime,
      size_bytes: bytes.byteLength,
      kind: mime === "application/pdf" ? "document" : "photo",
      caption: opts.caption?.slice(0, 300) || null,
      client_uuid: opts.clientUuid || undefined,
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id, path, duplicate: false };
}
