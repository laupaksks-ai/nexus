"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { establishmentSchema, speciesSchema, uuid } from "@/lib/validation/schemas";

export async function saveEstablishmentAction(id: string | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("establishments:manage");
    const raw = formObject(formData);
    const input = establishmentSchema.parse({ ...raw, active: id ? raw.active : "on" });
    if (id) {
      const estId = uuid.parse(id);
      const { error } = await ctx.supabase.from("establishments").update(input).eq("org_id", ctx.org.id).eq("id", estId);
      if (error) throw error;
      revalidatePath(`/establishments/${estId}`);
      revalidatePath("/establishments");
      return { ok: true, data: { id: estId }, message: "Establecimiento actualizado." };
    }
    const { data, error } = await ctx.supabase.from("establishments").insert({ ...input, org_id: ctx.org.id }).select("id").single();
    if (error) throw error;
    revalidatePath("/establishments");
    return { ok: true, data: { id: data.id }, message: "Establecimiento creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveSpeciesAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("species:manage");
    const input = speciesSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("species").insert({ ...input, org_id: ctx.org.id, is_system: false, active: true });
    if (error) throw error;
    revalidatePath("/settings/species");
    return { ok: true, data: undefined, message: `Especie “${input.name}” agregada.` };
  } catch (e) {
    return fail(e);
  }
}

export async function toggleSpeciesAction(id: string, active: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("species:manage");
    const { error } = await ctx.supabase.from("species").update({ active }).eq("org_id", ctx.org.id).eq("id", uuid.parse(id));
    if (error) throw error;
    revalidatePath("/settings/species");
    return { ok: true, data: undefined, message: active ? "Especie activada." : "Especie desactivada: no aparece al registrar animales nuevos (los existentes se conservan)." };
  } catch (e) {
    return fail(e);
  }
}
