"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { isoDate, taskCompletionSchema, taskSchema, uuid } from "@/lib/validation/schemas";

function touch(animalId?: string | null) {
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
  revalidatePath("/alerts");
  if (animalId) revalidatePath(`/animals/${animalId}`);
}

export async function createTaskAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("records:create");
    const v = taskSchema.parse(formObject(formData));
    let establishment = v.establishment_id;
    if (v.animal_id && !establishment) {
      const { data } = await ctx.supabase.from("animals").select("establishment_id").eq("org_id", ctx.org.id).eq("id", v.animal_id).single();
      establishment = data?.establishment_id ?? null;
    }
    const { data, error } = await ctx.supabase
      .from("tasks")
      .insert({ ...v, establishment_id: establishment, org_id: ctx.org.id, source: v.incident_id ? "incident" : "manual" })
      .select("id")
      .single();
    if (error) throw error;
    touch(v.animal_id);
    return { ok: true, data: { id: data.id }, message: "Tarea agendada." };
  } catch (e) {
    return fail(e);
  }
}

async function setStatus(id: string, patch: Record<string, unknown>) {
  const ctx = await authorize("records:create");
  const taskId = uuid.parse(id);
  const { data, error } = await ctx.supabase.from("tasks").update(patch).eq("org_id", ctx.org.id).eq("id", taskId).select("animal_id").single();
  if (error) throw error;
  touch(data.animal_id);
}

export async function completeTaskAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const { notes } = taskCompletionSchema.parse(formObject(formData));
    await setStatus(id, { status: "done", completion_notes: notes });
    return { ok: true, data: undefined, message: "Tarea completada." };
  } catch (e) {
    return fail(e);
  }
}

export async function reopenTaskAction(id: string): Promise<ActionResult> {
  try {
    await setStatus(id, { status: "pending" });
    return { ok: true, data: undefined, message: "Tarea reabierta." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelTaskAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const { notes } = taskCompletionSchema.parse(formObject(formData));
    if (!notes) return { ok: false, error: "Indicá el motivo de la cancelación.", fieldErrors: { notes: ["Obligatorio."] } };
    await setStatus(id, { status: "cancelled", completion_notes: notes });
    return { ok: true, data: undefined, message: "Tarea cancelada." };
  } catch (e) {
    return fail(e);
  }
}

export async function rescheduleTaskAction(id: string, input: { due_date: string; assigned_to?: string | null }): Promise<ActionResult> {
  try {
    const v = z.object({ due_date: isoDate, assigned_to: uuid.nullish() }).parse(input);
    await setStatus(id, v.assigned_to === undefined ? { due_date: v.due_date } : v);
    return { ok: true, data: undefined, message: "Tarea actualizada." };
  } catch (e) {
    return fail(e);
  }
}
