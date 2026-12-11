"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { animalSchema, archiveSchema, uuid } from "@/lib/validation/schemas";
import { findDuplicates, type DuplicateCandidate } from "@/server/animals";

export async function createAnimalAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("animals:write");
    const input = animalSchema.parse(formObject(formData));
    const { data, error } = await ctx.supabase
      .from("animals")
      .insert({ ...input, code: input.code ?? undefined, org_id: ctx.org.id })
      .select("id, code")
      .single();
    if (error) throw error;
    revalidatePath("/animals");
    return { ok: true, data: { id: data.id }, message: `Animal registrado como ${data.code}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function updateAnimalAction(id: string, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("animals:write");
    const animalId = uuid.parse(id);
    const input = animalSchema.parse(formObject(formData));
    const { data: current, error: e1 } = await ctx.supabase.from("animals").select("code, archived_at").eq("id", animalId).eq("org_id", ctx.org.id).single();
    if (e1) throw e1;
    if (current.archived_at) return { ok: false, error: "El animal está dado de baja. Reactivalo antes de editarlo." };
    const patch: Record<string, unknown> = { ...input };
    // El identificador interno solo lo cambian supervisores/administradores (también lo exige la base).
    if (!input.code || input.code === current.code || !can(ctx.role, "animals:archive")) delete patch.code;
    const { error } = await ctx.supabase.from("animals").update(patch).eq("id", animalId).eq("org_id", ctx.org.id);
    if (error) throw error;
    revalidatePath(`/animals/${animalId}`);
    revalidatePath("/animals");
    return { ok: true, data: { id: animalId }, message: "Ficha actualizada. El cambio quedó registrado en la auditoría." };
  } catch (e) {
    return fail(e);
  }
}

export async function archiveAnimalAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("animals:archive");
    const animalId = uuid.parse(id);
    const { reason, status } = archiveSchema.parse(formObject(formData));
    const { error } = await ctx.supabase
      .from("animals")
      .update({ archived_at: new Date().toISOString(), archived_reason: reason, health_status: status })
      .eq("id", animalId)
      .eq("org_id", ctx.org.id)
      .is("archived_at", null);
    if (error) throw error;
    revalidatePath(`/animals/${animalId}`);
    revalidatePath("/animals");
    return { ok: true, data: undefined, message: "Animal dado de baja. Su historial se conserva completo." };
  } catch (e) {
    return fail(e);
  }
}

export async function restoreAnimalAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("animals:archive");
    const animalId = uuid.parse(id);
    const { error } = await ctx.supabase
      .from("animals")
      .update({ archived_at: null, archived_reason: null, health_status: "observation" })
      .eq("id", animalId)
      .eq("org_id", ctx.org.id);
    if (error) throw error;
    revalidatePath(`/animals/${animalId}`);
    revalidatePath("/animals");
    return { ok: true, data: undefined, message: "Animal reactivado (queda en observación hasta revisar su estado)." };
  } catch (e) {
    return fail(e);
  }
}

/** Solo administradores y solo si no tiene historial sanitario (la base lo impide igualmente). */
export async function deleteAnimalAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("animals:delete");
    const animalId = uuid.parse(id);
    const { error, count } = await ctx.supabase.from("animals").delete({ count: "exact" }).eq("id", animalId).eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "No se encontró el animal." };
    revalidatePath("/animals");
    return { ok: true, data: undefined, message: "Registro eliminado. Quedó una copia en la auditoría." };
  } catch (e) {
    return fail(e);
  }
}

const dupSchema = z.object({
  name: z.string().max(120).nullish(),
  tag_number: z.string().max(60).nullish(),
  microchip: z.string().max(23).nullish(),
  species_id: z.string().max(40).nullish(),
  establishment_id: z.string().max(40).nullish(),
  exclude: z.string().max(40).nullish(),
});

export async function checkDuplicatesAction(input: z.input<typeof dupSchema>): Promise<ActionResult<DuplicateCandidate[]>> {
  try {
    const ctx = await authorize("data:read");
    const v = dupSchema.parse(input);
    const ok = (s: string | null | undefined) => (s && uuid.safeParse(s).success ? s : null);
    const data = await findDuplicates(ctx, { ...v, species_id: ok(v.species_id), establishment_id: ok(v.establishment_id) }, ok(v.exclude) ?? undefined);
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}
