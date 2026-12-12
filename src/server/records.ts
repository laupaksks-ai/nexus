import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { healthEventSchema, incidentSchema, inspectionSchema, noteSchema } from "@/lib/validation/schemas";

/**
 * Altas de registros de campo compartidas por las acciones del servidor y por
 * la sincronización sin conexión. Todas son idempotentes por client_uuid:
 * reenviar el mismo registro devuelve el existente en lugar de duplicarlo.
 */

export type CreateResult = { id: string; duplicate: boolean; label?: string };

export class ConflictError extends AppError {
  constructor(message: string) {
    super(message, 409);
    this.name = "ConflictError";
  }
}

async function existing(ctx: OrgContext, table: string, clientUuid: string | null | undefined): Promise<string | null> {
  if (!clientUuid) return null;
  const { data } = await ctx.supabase.from(table).select("id").eq("org_id", ctx.org.id).eq("client_uuid", clientUuid).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

/** Verifica el animal; si fue dado de baja después de cargar offline, informa un conflicto (salvo force). */
async function checkAnimal(ctx: OrgContext, animalId: string | null, force: boolean) {
  if (!animalId) return;
  const { data } = await ctx.supabase.from("animals").select("id, code, archived_at").eq("org_id", ctx.org.id).eq("id", animalId).maybeSingle();
  if (!data) throw new AppError("El animal ya no existe en la organización.", 404);
  if (data.archived_at && !force) throw new ConflictError(`El animal ${data.code} fue dado de baja mientras se cargaba este registro.`);
}

export async function createInspection(ctx: OrgContext, raw: unknown, opts: { force?: boolean } = {}): Promise<CreateResult> {
  const input = inspectionSchema.parse(raw);
  const dup = await existing(ctx, "inspections", input.client_uuid);
  if (dup) return { id: dup, duplicate: true };
  await checkAnimal(ctx, input.animal_id, Boolean(opts.force));
  const { data, error } = await ctx.supabase
    .from("inspections")
    .insert({
      ...input,
      org_id: ctx.org.id,
      performed_at: input.performed_at ?? undefined,
      client_uuid: input.client_uuid ?? undefined,
      inspector_id: ctx.user.id,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505" && input.client_uuid) {
      const again = await existing(ctx, "inspections", input.client_uuid);
      if (again) return { id: again, duplicate: true };
    }
    throw error;
  }
  return { id: data.id, duplicate: false };
}

export async function createIncident(ctx: OrgContext, raw: unknown, opts: { force?: boolean } = {}): Promise<CreateResult> {
  const input = incidentSchema.parse(raw);
  const dup = await existing(ctx, "incidents", input.client_uuid);
  if (dup) return { id: dup, duplicate: true };
  await checkAnimal(ctx, input.animal_id, Boolean(opts.force));
  const { data, error } = await ctx.supabase
    .from("incidents")
    .insert({ ...input, org_id: ctx.org.id, occurred_at: input.occurred_at ?? undefined, client_uuid: input.client_uuid ?? undefined })
    .select("id, code")
    .single();
  if (error) {
    if (error.code === "23505" && input.client_uuid) {
      const again = await existing(ctx, "incidents", input.client_uuid);
      if (again) return { id: again, duplicate: true };
    }
    throw error;
  }
  return { id: data.id, duplicate: false, label: data.code };
}

export async function createNote(ctx: OrgContext, raw: unknown, opts: { force?: boolean } = {}): Promise<CreateResult> {
  const input = noteSchema.parse(raw);
  const dup = await existing(ctx, "animal_notes", input.client_uuid);
  if (dup) return { id: dup, duplicate: true };
  await checkAnimal(ctx, input.animal_id, Boolean(opts.force));
  const { data, error } = await ctx.supabase
    .from("animal_notes")
    .insert({ ...input, org_id: ctx.org.id, client_uuid: input.client_uuid ?? undefined })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id, duplicate: false };
}

export async function createHealthEvent(ctx: OrgContext, raw: unknown, opts: { force?: boolean } = {}): Promise<CreateResult> {
  const input = healthEventSchema.parse(raw);
  const dup = await existing(ctx, "health_events", input.client_uuid);
  if (dup) return { id: dup, duplicate: true };
  await checkAnimal(ctx, input.animal_id, Boolean(opts.force));
  const { data, error } = await ctx.supabase
    .from("health_events")
    .insert({ ...input, org_id: ctx.org.id, client_uuid: input.client_uuid ?? undefined })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id, duplicate: false };
}
