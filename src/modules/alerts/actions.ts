"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { alertUpdateSchema, manualAlertSchema, uuid } from "@/lib/validation/schemas";
import { refreshAlerts } from "@/server/lookups";

function touch() {
  revalidatePath("/alerts");
  revalidatePath("/dashboard");
}

/** Estado, responsable, fecha y notas de una alerta (queda en auditoría). */
export async function updateAlertAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("alerts:handle");
    const v = alertUpdateSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("alerts").update(v).eq("org_id", ctx.org.id).eq("id", uuid.parse(id));
    if (error) throw error;
    touch();
    return { ok: true, data: undefined, message: "Alerta actualizada." };
  } catch (e) {
    return fail(e);
  }
}

export async function quickAlertStatusAction(id: string, status: "acknowledged" | "resolved" | "open"): Promise<ActionResult> {
  try {
    const ctx = await authorize("alerts:handle");
    if (!["acknowledged", "resolved", "open"].includes(status)) return { ok: false, error: "Estado inválido." };
    const patch: Record<string, unknown> = { status };
    if (status === "acknowledged") patch.assigned_to = ctx.user.id;
    const { error } = await ctx.supabase.from("alerts").update(patch).eq("org_id", ctx.org.id).eq("id", uuid.parse(id));
    if (error) throw error;
    touch();
    return { ok: true, data: undefined, message: status === "acknowledged" ? "Alerta tomada." : status === "resolved" ? "Alerta resuelta." : "Alerta reabierta." };
  } catch (e) {
    return fail(e);
  }
}

/** Alerta cargada por una persona (aviso operativo, no criterio clínico automático). */
export async function createManualAlertAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("alerts:handle");
    const v = manualAlertSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("alerts").insert({
      ...v,
      org_id: ctx.org.id,
      rule_key: "manual",
      dedupe_key: `manual:${crypto.randomUUID()}`,
      created_by: ctx.user.id,
    });
    if (error) throw error;
    touch();
    return { ok: true, data: undefined, message: "Alerta creada." };
  } catch (e) {
    return fail(e);
  }
}

export async function refreshAlertsAction(): Promise<ActionResult<{ open: number }>> {
  try {
    const ctx = await authorize("data:read");
    const open = await refreshAlerts(ctx, true);
    touch();
    return { ok: true, data: { open }, message: "Alertas recalculadas." };
  } catch (e) {
    return fail(e);
  }
}
