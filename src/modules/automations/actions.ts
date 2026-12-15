"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { serverEnv } from "@/lib/env.server";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { uuid } from "@/lib/validation/schemas";
import { messagingRuntime } from "@/server/automations/runtime";
import { runAutomationWorker } from "@/server/automations/worker";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "@/server/crypto";
import { verifyWhatsAppCredentials } from "@/server/integrations/whatsapp";
import { ruleSchema, templateSchema, whatsappSchema } from "./schema";

function revalidateAutomations() {
  for (const p of ["/automations", "/automations/templates", "/automations/messages", "/settings/whatsapp"]) revalidatePath(p);
}

// ── Plantillas ──────────────────────────────────────────────────────────────

export async function saveTemplateAction(templateId: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("automations:manage");
    const input = templateSchema.parse(formObject(formData));
    const { error } = templateId
      ? await ctx.supabase.from("message_templates").update(input).eq("id", uuid.parse(templateId)).eq("tenant_id", ctx.tenant.id)
      : await ctx.supabase.from("message_templates").insert({ ...input, tenant_id: ctx.tenant.id });
    if (error) throw error;
    revalidateAutomations();
    return { ok: true, data: undefined, message: "Plantilla guardada." };
  } catch (e) {
    return fail(e);
  }
}

export async function setTemplateActiveAction(templateId: string, active: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("automations:manage");
    const { error } = await ctx.supabase.from("message_templates").update({ active }).eq("id", uuid.parse(templateId)).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    revalidateAutomations();
    return { ok: true, data: undefined, message: active ? "Plantilla activada." : "Plantilla desactivada: las reglas que la usan no envían." };
  } catch (e) {
    return fail(e);
  }
}

// ── Reglas ──────────────────────────────────────────────────────────────────

export async function saveRuleAction(ruleId: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("automations:manage");
    const input = ruleSchema.parse(formObject(formData));
    if (ruleId) {
      const { event: _event, ...update } = input;
      const { error } = await ctx.supabase.from("automation_rules").update(update).eq("id", uuid.parse(ruleId)).eq("tenant_id", ctx.tenant.id);
      if (error) throw error;
    } else {
      const { error } = await ctx.supabase.from("automation_rules").insert({ ...input, tenant_id: ctx.tenant.id });
      if (error) throw error;
    }
    revalidateAutomations();
    return { ok: true, data: undefined, message: "Regla guardada." };
  } catch (e) {
    return fail(e);
  }
}

export async function setRuleEnabledAction(ruleId: string, enabled: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("automations:manage");
    const { error } = await ctx.supabase.from("automation_rules").update({ enabled }).eq("id", uuid.parse(ruleId)).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    revalidateAutomations();
    return { ok: true, data: undefined, message: enabled ? "Regla activada." : "Regla desactivada." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteRuleAction(ruleId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("automations:manage");
    const { error } = await ctx.supabase.from("automation_rules").delete().eq("id", uuid.parse(ruleId)).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    revalidateAutomations();
    return { ok: true, data: undefined, message: "Regla eliminada." };
  } catch (e) {
    return fail(e);
  }
}

// ── Cola de envíos ──────────────────────────────────────────────────────────

/** Procesa ya mismo los trabajos indicados (si el servidor puede enviar); si no, quedan para el worker. */
async function processNow(jobIds: string[]): Promise<"sent" | "queued" | "failed"> {
  const runtime = messagingRuntime();
  if (!runtime.ok) return "queued";
  const s = await runAutomationWorker(runtime.service, runtime.config, { jobIds });
  if (s.sent > 0) return "sent";
  if (s.failed > 0 || s.skipped > 0) return "failed";
  return "queued";
}

export async function sendTemplateMessageAction(orderId: string, templateId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("messages:send");
    const { data: jobId, error } = await ctx.supabase.rpc("enqueue_manual_message", { p_order: uuid.parse(orderId), p_template: uuid.parse(templateId) });
    if (error) throw error;
    const result = await processNow([jobId]);
    revalidatePath(`/repairs/${orderId}`);
    revalidatePath("/automations/messages");
    if (result === "failed") throw new AppError("No se pudo enviar el mensaje. Mirá el motivo en Automatizaciones → Mensajes.");
    return { ok: true, data: undefined, message: result === "sent" ? "Mensaje enviado por WhatsApp." : "Mensaje en cola: se enviará en unos minutos." };
  } catch (e) {
    return fail(e);
  }
}

export async function retryJobAction(jobId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("messages:send");
    const id = uuid.parse(jobId);
    const { error } = await ctx.supabase.rpc("retry_automation_job", { p_job: id });
    if (error) throw error;
    const result = await processNow([id]);
    revalidateAutomations();
    return { ok: true, data: undefined, message: result === "sent" ? "Mensaje enviado." : result === "failed" ? "Volvió a fallar: revisá el motivo." : "Vuelto a la cola." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelJobAction(jobId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("messages:send");
    const { error } = await ctx.supabase.rpc("cancel_automation_job", { p_job: uuid.parse(jobId) });
    if (error) throw error;
    revalidateAutomations();
    return { ok: true, data: undefined, message: "Envío cancelado." };
  } catch (e) {
    return fail(e);
  }
}

// ── Conexión de WhatsApp ────────────────────────────────────────────────────

/**
 * Verifica las credenciales contra la API real de Meta ANTES de guardarlas; se
 * guardan cifradas y solo el servidor (clave de servicio) marca "conectado".
 */
export async function connectWhatsAppAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const runtime = messagingRuntime();
    if (!runtime.ok) throw new AppError(`El servidor no tiene configurado: ${runtime.missing.join(", ")}. Ver docs/INTEGRACIONES.md.`);
    const input = whatsappSchema.parse(formObject(formData));
    const check = await verifyWhatsAppCredentials({
      phoneNumberId: input.phone_number_id,
      accessToken: input.access_token,
      graphVersion: serverEnv().WHATSAPP_GRAPH_VERSION,
    });
    if (!check.ok) throw new AppError(`WhatsApp rechazó los datos: ${check.error}`);

    const ciphertext = encryptSecret(input.access_token, parseEncryptionKey(serverEnv().NEXUS_ENCRYPTION_KEY));
    const { error } = await ctx.supabase.rpc("save_whatsapp_account", {
      p_tenant: ctx.tenant.id,
      p_phone_number_id: input.phone_number_id,
      p_business_account_id: input.business_account_id ?? "",
      p_ciphertext: ciphertext,
    });
    if (error) throw error;
    const { error: statusError } = await runtime.service.rpc("set_whatsapp_status", {
      p_tenant: ctx.tenant.id,
      p_status: "connected",
      p_display_phone: check.displayPhone,
      p_verified_name: check.verifiedName,
    });
    if (statusError) throw statusError;
    revalidateAutomations();
    return { ok: true, data: undefined, message: `WhatsApp conectado: ${check.displayPhone}.` };
  } catch (e) {
    return fail(e);
  }
}

/** Vuelve a probar las credenciales guardadas (p. ej. después de un error). */
export async function recheckWhatsAppAction(): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const runtime = messagingRuntime();
    if (!runtime.ok) throw new AppError(`El servidor no tiene configurado: ${runtime.missing.join(", ")}.`);
    const { data, error } = await runtime.service.rpc("whatsapp_credentials", { p_tenant: ctx.tenant.id });
    if (error) throw error;
    const row = data?.[0];
    if (!row?.phone_number_id || !row.access_token_ciphertext) throw new AppError("No hay una cuenta de WhatsApp cargada.");
    let token: string;
    try {
      token = decryptSecret(row.access_token_ciphertext, runtime.config.encryptionKey);
    } catch {
      throw new AppError("No se pudo descifrar el token guardado (¿cambió NEXUS_ENCRYPTION_KEY?). Volvé a cargarlo.");
    }
    const check = await verifyWhatsAppCredentials({ phoneNumberId: row.phone_number_id, accessToken: token, graphVersion: runtime.config.graphVersion });
    const { error: statusError } = await runtime.service.rpc(
      "set_whatsapp_status",
      check.ok
        ? { p_tenant: ctx.tenant.id, p_status: "connected", p_display_phone: check.displayPhone, p_verified_name: check.verifiedName }
        : { p_tenant: ctx.tenant.id, p_status: "error", p_error: check.error },
    );
    if (statusError) throw statusError;
    revalidateAutomations();
    if (!check.ok) throw new AppError(`WhatsApp rechazó las credenciales: ${check.error}`);
    return { ok: true, data: undefined, message: "Conexión verificada." };
  } catch (e) {
    return fail(e);
  }
}

export async function disconnectWhatsAppAction(): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const { error } = await ctx.supabase.rpc("disconnect_whatsapp", { p_tenant: ctx.tenant.id });
    if (error) throw error;
    revalidateAutomations();
    return { ok: true, data: undefined, message: "WhatsApp desconectado. Los envíos pendientes se cancelaron." };
  } catch (e) {
    return fail(e);
  }
}
