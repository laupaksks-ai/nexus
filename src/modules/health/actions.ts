"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { healthEventSchema, noteSchema, uuid, voidSchema } from "@/lib/validation/schemas";

const TASK_KIND_FOR_EVENT: Record<string, string | undefined> = {
  vaccination: "vaccination",
  deworming: "deworming",
  vet_control: "vet_control",
  treatment: "treatment_followup",
};

export async function createHealthEventAction(formData: FormData): Promise<ActionResult<{ id: string; tasksCompleted: number }>> {
  try {
    const ctx = await authorize("records:create");
    const input = healthEventSchema.parse(formObject(formData));
    const { data: animal } = await ctx.supabase.from("animals").select("id, archived_at").eq("org_id", ctx.org.id).eq("id", input.animal_id).maybeSingle();
    if (!animal) return { ok: false, error: "No se encontró el animal." };
    if (animal.archived_at) return { ok: false, error: "El animal está dado de baja: no se registran nuevas actuaciones." };

    const { data, error } = await ctx.supabase
      .from("health_events")
      .insert({ ...input, org_id: ctx.org.id, client_uuid: input.client_uuid ?? undefined })
      .select("id")
      .single();
    if (error) throw error;

    // Cierra las tareas pendientes equivalentes (vencidas o de los próximos 30 días).
    let tasksCompleted = 0;
    const taskKind = TASK_KIND_FOR_EVENT[input.kind];
    if (taskKind && formData.get("complete_tasks") === "1") {
      const limit = new Date(`${input.event_date}T12:00:00Z`);
      limit.setUTCDate(limit.getUTCDate() + 30);
      const { data: done } = await ctx.supabase
        .from("tasks")
        .update({ status: "done", completion_notes: `Cumplida con la actuación registrada el ${input.event_date}.` })
        .eq("org_id", ctx.org.id)
        .eq("animal_id", input.animal_id)
        .eq("kind", taskKind)
        .eq("status", "pending")
        .lte("due_date", limit.toISOString().slice(0, 10))
        .or(`origin_id.is.null,origin_id.neq.${data.id}`)
        .select("id");
      tasksCompleted = done?.length ?? 0;
    }
    revalidatePath(`/animals/${input.animal_id}`);
    revalidatePath("/calendar");
    return {
      ok: true,
      data: { id: data.id, tasksCompleted },
      message: `Actuación registrada${input.next_due_date ? " y próxima fecha agendada" : ""}${tasksCompleted ? ` · ${tasksCompleted} tarea(s) pendiente(s) marcada(s) como cumplida(s)` : ""}.`,
    };
  } catch (e) {
    return fail(e);
  }
}

const VOIDABLE = { health_events: "actuación", inspections: "inspección", animal_notes: "observación" } as const;
const voidTable = z.enum(Object.keys(VOIDABLE) as [keyof typeof VOIDABLE, ...(keyof typeof VOIDABLE)[]]);

/**
 * Anulación (nunca borrado): el registro queda visible, tachado, con motivo,
 * autor y fecha. La base impide modificarlo luego y cancela sus tareas derivadas.
 */
export async function voidRecordAction(table: string, id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("records:void");
    const t = voidTable.parse(table);
    const recordId = uuid.parse(id);
    const { reason } = voidSchema.parse(formObject(formData));
    const { data, error } = await ctx.supabase
      .from(t)
      .update({ voided_at: new Date().toISOString(), void_reason: reason })
      .eq("org_id", ctx.org.id)
      .eq("id", recordId)
      .is("voided_at", null)
      .select("id, animal_id")
      .maybeSingle();
    if (error) throw error;
    if (!data) return { ok: false, error: "El registro no existe o ya estaba anulado." };
    if (data.animal_id) revalidatePath(`/animals/${data.animal_id}`);
    revalidatePath("/inspections");
    return { ok: true, data: undefined, message: `${VOIDABLE[t][0].toUpperCase()}${VOIDABLE[t].slice(1)} anulada. Se conserva en el historial con el motivo.` };
  } catch (e) {
    return fail(e);
  }
}

export async function createNoteAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("records:create");
    const input = noteSchema.parse(formObject(formData));
    const { data, error } = await ctx.supabase
      .from("animal_notes")
      .insert({ ...input, org_id: ctx.org.id, client_uuid: input.client_uuid ?? undefined })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath(`/animals/${input.animal_id}`);
    return { ok: true, data: { id: data.id }, message: input.is_concern ? "Observación registrada y marcada como preocupante." : "Observación registrada." };
  } catch (e) {
    return fail(e);
  }
}

const statusSchema = z.object({ status: z.enum(["healthy", "observation", "sick", "treatment", "isolation"]) });

/** Cambio rápido de estado sanitario desde la ficha (auditable). */
export async function setHealthStatusAction(animalId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("animals:write");
    const id = uuid.parse(animalId);
    const { status } = statusSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("animals").update({ health_status: status }).eq("org_id", ctx.org.id).eq("id", id).is("archived_at", null);
    if (error) throw error;
    revalidatePath(`/animals/${id}`);
    return { ok: true, data: undefined, message: "Estado sanitario actualizado." };
  } catch (e) {
    return fail(e);
  }
}
