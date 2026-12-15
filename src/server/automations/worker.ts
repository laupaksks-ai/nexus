import "server-only";
import { z } from "zod";
import type { ServiceSupabase } from "@/lib/supabase/service";
import { buildTemplateValues, bodyUsesPortalLink, renderTemplate, templateParams } from "@/modules/automations/template";
import { decryptSecret } from "@/server/crypto";
import { sendWhatsAppMessage, type OutgoingMessage, type SendResult } from "@/server/integrations/whatsapp";

/**
 * Worker de automatizaciones: encola las reglas programadas, toma trabajos de la
 * cola (FOR UPDATE SKIP LOCKED en la base), arma el mensaje con datos reales,
 * lo envía por WhatsApp Cloud API y registra el resultado. Reintentos,
 * idempotencia y avisos viven en las funciones SQL (complete_automation_job).
 */

export interface WorkerConfig {
  appUrl: string;
  graphVersion: string;
  encryptionKey: Buffer;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

export interface WorkerSummary {
  scheduled: number;
  claimed: number;
  sent: number;
  retried: number;
  failed: number;
  skipped: number;
}

const num = z.union([z.number(), z.string()]);
const contextSchema = z.object({
  job: z.object({ id: z.string(), tenant_id: z.string(), repair_order_id: z.string().nullable() }),
  tenant: z.object({
    name: z.string(),
    phone: z.string().nullable(),
    address: z.string().nullable(),
    timezone: z.string(),
    currency: z.string(),
    access: z.string().nullable(),
  }),
  customer: z.object({ name: z.string() }),
  to: z.string().nullable(),
  order: z
    .object({
      number: z.string(),
      status: z.string(),
      device: z.string(),
      quoted_price: num.nullable(),
      final_price: num.nullable(),
      amount_paid: num,
      estimated_delivery_at: z.string().nullable(),
    })
    .nullable(),
  warranty_ends_at: z.string().nullable(),
  template: z.object({ body: z.string(), wa_template_name: z.string().nullable(), wa_language: z.string(), active: z.boolean() }),
});

type Outcome = { outcome: "sent"; messageId: string; to: string; body: string } | { outcome: "retry" | "failed" | "skipped"; error: string };

type TenantCreds = { ok: true; phoneNumberId: string; accessToken: string } | { ok: false; error: string };

export async function runAutomationWorker(
  service: ServiceSupabase,
  config: WorkerConfig,
  opts: { jobIds?: string[]; limit?: number } = {},
): Promise<WorkerSummary> {
  const summary: WorkerSummary = { scheduled: 0, claimed: 0, sent: 0, retried: 0, failed: 0, skipped: 0 };

  if (!opts.jobIds) {
    const { data, error } = await service.rpc("enqueue_scheduled_automations");
    if (error) throw error;
    summary.scheduled = data ?? 0;
  }

  const { data: jobs, error } = await service.rpc("claim_automation_jobs", { p_limit: opts.limit ?? 25, p_ids: opts.jobIds ?? null });
  if (error) throw error;
  summary.claimed = jobs?.length ?? 0;

  const creds = new Map<string, TenantCreds>();
  for (const job of jobs ?? []) {
    let result: Outcome;
    try {
      result = await processJob(service, config, job.id, job.tenant_id, creds);
    } catch (e) {
      result = { outcome: "retry", error: e instanceof Error ? e.message : "Error inesperado del worker" };
    }
    const { data: status, error: completeError } = await service.rpc("complete_automation_job", {
      p_job: job.id,
      p_outcome: result.outcome,
      p_error: result.outcome === "sent" ? null : result.error,
      p_provider_message_id: result.outcome === "sent" ? result.messageId : null,
      p_to: result.outcome === "sent" ? result.to : null,
      p_body: result.outcome === "sent" ? result.body : null,
    });
    if (completeError) throw completeError;
    if (status === "sent") summary.sent++;
    else if (status === "pending") summary.retried++;
    else if (status === "failed") summary.failed++;
    else summary.skipped++;
  }
  return summary;
}

async function processJob(
  service: ServiceSupabase,
  config: WorkerConfig,
  jobId: string,
  tenantId: string,
  cache: Map<string, TenantCreds>,
): Promise<Outcome> {
  const { data: raw, error } = await service.rpc("automation_job_context", { p_job: jobId });
  if (error) throw error;
  const ctx = contextSchema.parse(raw);

  if (ctx.tenant.access !== "full") return { outcome: "skipped", error: "La suscripción del negocio no está activa." };
  if (!ctx.template.active) return { outcome: "skipped", error: "La plantilla está desactivada." };
  if (!ctx.to) return { outcome: "skipped", error: "El cliente no tiene un celular válido o no quiere recibir mensajes." };

  let creds = cache.get(tenantId);
  if (!creds) {
    creds = await loadCredentials(service, config, tenantId);
    cache.set(tenantId, creds);
  }
  if (!creds.ok) return { outcome: "skipped", error: creds.error };

  let portalUrl: string | null = null;
  if (ctx.job.repair_order_id && bodyUsesPortalLink(ctx.template.body)) {
    const { data: token, error: tokenError } = await service.rpc("issue_portal_token", { p_order: ctx.job.repair_order_id, p_days: 60 });
    if (tokenError) throw tokenError;
    portalUrl = `${config.appUrl}/portal/${token}`;
  }

  const values = buildTemplateValues(ctx, portalUrl);
  const body = renderTemplate(ctx.template.body, values);
  const message: OutgoingMessage = ctx.template.wa_template_name
    ? { kind: "template", to: ctx.to, name: ctx.template.wa_template_name, language: ctx.template.wa_language, params: templateParams(ctx.template.body, values) }
    : { kind: "text", to: ctx.to, body };

  const sent: SendResult = await sendWhatsAppMessage(
    { phoneNumberId: creds.phoneNumberId, accessToken: creds.accessToken, graphVersion: config.graphVersion },
    message,
    config.fetchImpl,
  );
  if (sent.ok) return { outcome: "sent", messageId: sent.messageId, to: ctx.to, body };

  if (sent.credentialsInvalid) {
    await service.rpc("set_whatsapp_status", { p_tenant: tenantId, p_status: "error", p_error: sent.error });
    cache.set(tenantId, { ok: false, error: sent.error });
  }
  return { outcome: sent.retryable ? "retry" : "failed", error: sent.error };
}

async function loadCredentials(service: ServiceSupabase, config: WorkerConfig, tenantId: string): Promise<TenantCreds> {
  const { data, error } = await service.rpc("whatsapp_credentials", { p_tenant: tenantId });
  if (error) throw error;
  const row = data?.[0];
  if (!row?.phone_number_id || !row.access_token_ciphertext || row.status !== "connected") {
    return { ok: false, error: "WhatsApp no está conectado para este negocio." };
  }
  try {
    return { ok: true, phoneNumberId: row.phone_number_id, accessToken: decryptSecret(row.access_token_ciphertext, config.encryptionKey) };
  } catch {
    const msg = "No se pudo descifrar el token de WhatsApp (¿cambió NEXUS_ENCRYPTION_KEY?). Volvé a cargarlo en Configuración.";
    await service.rpc("set_whatsapp_status", { p_tenant: tenantId, p_status: "error", p_error: msg });
    return { ok: false, error: msg };
  }
}
