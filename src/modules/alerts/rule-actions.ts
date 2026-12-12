"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { professionalValidationSchema, ruleParamsSchema, uuid } from "@/lib/validation/schemas";
import { refreshAlerts } from "@/server/lookups";

const ruleUpdate = z.object({
  enabled: z.boolean(),
  severity: z.enum(["critical", "high", "moderate", "info"]),
  params: ruleParamsSchema,
});

async function loadRule(ctx: Awaited<ReturnType<typeof authorize>>, id: string) {
  const { data, error } = await ctx.supabase.from("alert_rules").select("id, category, params, reviewed_at").eq("org_id", ctx.org.id).eq("id", uuid.parse(id)).single();
  if (error) throw error;
  return data as { id: string; category: "operational" | "clinical"; params: Record<string, number>; reviewed_at: string | null };
}

function sameKeys(a: Record<string, unknown>, b: Record<string, unknown>) {
  const ka = Object.keys(a).sort().join();
  return ka === Object.keys(b).sort().join();
}

/** Activa/desactiva una regla y ajusta nivel y umbrales (solo administradores). */
export async function updateRuleAction(id: string, input: z.input<typeof ruleUpdate>): Promise<ActionResult> {
  try {
    const ctx = await authorize("alert_rules:manage");
    const v = ruleUpdate.parse(input);
    const rule = await loadRule(ctx, id);
    if (!sameKeys(rule.params, v.params)) return { ok: false, error: "Parámetros inválidos para esta regla." };
    const paramsChanged = JSON.stringify(rule.params) !== JSON.stringify({ ...rule.params, ...v.params });
    if (rule.category === "clinical" && v.enabled && (!rule.reviewed_at || paramsChanged)) {
      return { ok: false, error: "Los criterios clínicos se activan registrando la revisión de un profesional veterinario." };
    }
    const { error } = await ctx.supabase.from("alert_rules").update(v).eq("org_id", ctx.org.id).eq("id", rule.id);
    if (error) throw error;
    await refreshAlerts(ctx, true);
    revalidatePath("/settings/alerts");
    revalidatePath("/alerts");
    return {
      ok: true,
      data: undefined,
      message: rule.category === "clinical" && paramsChanged ? "Regla actualizada. El cambio de criterio requiere una nueva revisión veterinaria." : "Regla actualizada.",
    };
  } catch (e) {
    return fail(e);
  }
}

/** Registra la revisión de un profesional veterinario y activa el criterio clínico. */
export async function reviewClinicalRuleAction(id: string, input: { name: string; license: string; confirm: boolean; severity: string; params: Record<string, number> }): Promise<ActionResult> {
  try {
    const ctx = await authorize("alert_rules:manage");
    const review = professionalValidationSchema.parse(input);
    const severity = z.enum(["critical", "high", "moderate", "info"]).parse(input.severity);
    const params = ruleParamsSchema.parse(input.params);
    const rule = await loadRule(ctx, id);
    if (rule.category !== "clinical") return { ok: false, error: "Solo los criterios clínicos requieren revisión." };
    if (!sameKeys(rule.params, params)) return { ok: false, error: "Parámetros inválidos para esta regla." };
    const { error } = await ctx.supabase
      .from("alert_rules")
      .update({ params, severity, enabled: true, reviewed_by_name: review.name, reviewed_license: review.license, reviewed_at: new Date().toISOString() })
      .eq("org_id", ctx.org.id)
      .eq("id", rule.id);
    if (error) throw error;
    await refreshAlerts(ctx, true);
    revalidatePath("/settings/alerts");
    revalidatePath("/alerts");
    return { ok: true, data: undefined, message: "Revisión registrada. Criterio activo." };
  } catch (e) {
    return fail(e);
  }
}
