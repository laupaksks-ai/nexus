"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { INCIDENT_STATUS } from "@/lib/labels";
import { formObject } from "@/lib/form";
import { incidentStatusSchema, incidentUpdateSchema, optionalUuid, uuid } from "@/lib/validation/schemas";
import { createIncident } from "@/server/records";

export async function createIncidentAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("records:create");
    const raw = formObject(formData);
    const res = await createIncident(ctx, { ...raw, signs: formData.getAll("signs").map(String).join(",") || raw.signs });
    revalidatePath("/incidents");
    revalidatePath("/dashboard");
    if (typeof raw.animal_id === "string" && raw.animal_id) revalidatePath(`/animals/${raw.animal_id}`);
    return { ok: true, data: { id: res.id }, message: res.duplicate ? "El caso ya estaba registrado." : `Caso ${res.label ?? ""} registrado.` };
  } catch (e) {
    return fail(e);
  }
}

/** Cambio de estado: queda una entrada en la bitácora con el estado anterior y el nuevo. */
export async function updateIncidentStatusAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("records:create");
    const incidentId = uuid.parse(id);
    const input = incidentStatusSchema.parse(formObject(formData));
    const { data: current, error: e1 } = await ctx.supabase.from("incidents").select("status").eq("org_id", ctx.org.id).eq("id", incidentId).single();
    if (e1) throw e1;
    if (current.status === input.status && !input.note) return { ok: false, error: "El caso ya tiene ese estado." };
    if ((input.status === "resolved" || input.status === "closed") && !input.resolution) {
      return { ok: false, error: "Describí cómo se resolvió el caso.", fieldErrors: { resolution: ["Obligatorio para resolver o cerrar."] } };
    }
    const patch: Record<string, unknown> = { status: input.status };
    if (input.resolution) patch.resolution = input.resolution;
    const { error } = await ctx.supabase.from("incidents").update(patch).eq("org_id", ctx.org.id).eq("id", incidentId);
    if (error) throw error;
    const body =
      input.note ??
      (current.status !== input.status ? `Estado: ${INCIDENT_STATUS[current.status as keyof typeof INCIDENT_STATUS].label} → ${INCIDENT_STATUS[input.status].label}.` : "Actualización.");
    const { error: e2 } = await ctx.supabase.from("incident_updates").insert({
      org_id: ctx.org.id,
      incident_id: incidentId,
      body: input.resolution && !input.note ? `${body}\nResolución: ${input.resolution}` : body,
      status_from: current.status,
      status_to: input.status,
    });
    if (e2) throw e2;
    revalidatePath(`/incidents/${incidentId}`);
    revalidatePath("/incidents");
    return { ok: true, data: undefined, message: "Caso actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function addIncidentUpdateAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("records:create");
    const incidentId = uuid.parse(id);
    const { body } = incidentUpdateSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("incident_updates").insert({ org_id: ctx.org.id, incident_id: incidentId, body });
    if (error) throw error;
    revalidatePath(`/incidents/${incidentId}`);
    return { ok: true, data: undefined, message: "Seguimiento agregado." };
  } catch (e) {
    return fail(e);
  }
}

const flagsSchema = z.object({
  assigned_to: optionalUuid,
  severity: z.enum(["low", "moderate", "high", "critical"]),
  suspected_outbreak: z.boolean(),
  zoonotic_suspicion: z.boolean(),
  vet_notified: z.boolean(),
  vet_name: z.string().trim().max(160).nullish(),
});

/** Severidad, responsable, sospechas y notificación veterinaria (auditado por la base). */
export async function updateIncidentFlagsAction(id: string, input: z.input<typeof flagsSchema>): Promise<ActionResult> {
  try {
    const ctx = await authorize("records:create");
    const incidentId = uuid.parse(id);
    const v = flagsSchema.parse(input);
    const { error } = await ctx.supabase
      .from("incidents")
      .update({ ...v, vet_name: v.vet_name || null })
      .eq("org_id", ctx.org.id)
      .eq("id", incidentId);
    if (error) throw error;
    revalidatePath(`/incidents/${incidentId}`);
    return { ok: true, data: undefined, message: "Caso actualizado." };
  } catch (e) {
    return fail(e);
  }
}
