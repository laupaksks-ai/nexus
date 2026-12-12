"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { orIlike, searchTerm } from "@/lib/search";
import { createInspection } from "@/server/records";

export interface AnimalOption {
  id: string;
  code: string;
  name: string | null;
  species_id: string;
  species_name: string;
  establishment_id: string | null;
  tag_number: string | null;
  health_status: string;
}

export async function createInspectionAction(payload: unknown): Promise<ActionResult<{ id: string; duplicate: boolean }>> {
  try {
    const ctx = await authorize("records:create");
    const res = await createInspection(ctx, payload);
    revalidatePath("/inspections");
    revalidatePath("/dashboard");
    const animalId = (payload as { animal_id?: string } | null)?.animal_id;
    if (animalId) revalidatePath(`/animals/${animalId}`);
    return { ok: true, data: res, message: res.duplicate ? "La inspección ya estaba registrada." : "Inspección registrada." };
  } catch (e) {
    return fail(e);
  }
}

const searchSchema = z.object({ q: z.string().max(80).default(""), establishment: z.uuid().nullish() });

/** Búsqueda rápida de animales para formularios de campo (nombre, código, caravana, microchip). */
export async function searchAnimalsAction(input: z.input<typeof searchSchema>): Promise<ActionResult<AnimalOption[]>> {
  try {
    const ctx = await authorize("data:read");
    const { q, establishment } = searchSchema.parse(input);
    const term = searchTerm(q);
    let query = ctx.supabase
      .from("animals")
      .select("id, code, name, species_id, establishment_id, tag_number, health_status, species(name)")
      .eq("org_id", ctx.org.id)
      .is("archived_at", null);
    if (establishment) query = query.eq("establishment_id", establishment);
    if (term) query = query.or(orIlike(["name", "code", "tag_number", "microchip"], term));
    const { data, error } = await query.order("code").limit(25);
    if (error) throw error;
    return {
      ok: true,
      data: ((data ?? []) as unknown as (Omit<AnimalOption, "species_name"> & { species: { name: string } | null })[]).map(({ species, ...a }) => ({ ...a, species_name: species?.name ?? "" })),
    };
  } catch (e) {
    return fail(e);
  }
}
