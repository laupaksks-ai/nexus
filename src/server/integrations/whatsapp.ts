import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Adaptador de WhatsApp Business Cloud API (Graph API de Meta).
 * Sin credenciales no hay envío: nunca se simula una respuesta del proveedor.
 * La documentación de configuración está en docs/INTEGRACIONES.md.
 */

export interface WhatsAppCredentials {
  phoneNumberId: string;
  accessToken: string;
  graphVersion: string;
}

export type OutgoingMessage =
  | { kind: "text"; to: string; body: string }
  | { kind: "template"; to: string; name: string; language: string; params: string[] };

export type SendResult =
  | { ok: true; messageId: string }
  | { ok: false; retryable: boolean; error: string; credentialsInvalid: boolean };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const GRAPH = "https://graph.facebook.com";

export function buildMessagePayload(msg: OutgoingMessage): Record<string, unknown> {
  if (msg.kind === "text") {
    return { messaging_product: "whatsapp", recipient_type: "individual", to: msg.to, type: "text", text: { preview_url: true, body: msg.body } };
  }
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: msg.to,
    type: "template",
    template: {
      name: msg.name,
      language: { code: msg.language },
      ...(msg.params.length ? { components: [{ type: "body", parameters: msg.params.map((text) => ({ type: "text", text })) }] } : {}),
    },
  };
}

interface GraphError {
  error?: { message?: string; code?: number; error_subcode?: number; error_data?: { details?: string } };
}

/** Errores de la Graph API con mensaje en español y si conviene reintentar. */
export function classifyGraphError(httpStatus: number, body: unknown): Extract<SendResult, { ok: false }> {
  const err = (body as GraphError | null)?.error;
  const code = err?.code;
  const detail = err?.error_data?.details ?? err?.message ?? `HTTP ${httpStatus}`;
  const result = (retryable: boolean, error: string, credentialsInvalid = false) => ({ ok: false as const, retryable, error: error.slice(0, 480), credentialsInvalid });

  if (code === 190 || httpStatus === 401) return result(false, `Token de acceso inválido o vencido (${detail}).`, true);
  if (code === 10 || code === 200 || (code === 100 && /permission/i.test(detail))) {
    return result(false, `La app no tiene permiso para este número (${detail}).`, true);
  }
  if (code === 131047) return result(false, "Pasaron más de 24 h desde el último mensaje del cliente: hace falta una plantilla aprobada por Meta.");
  if (code === 131026) return result(false, "El número no tiene WhatsApp o no puede recibir mensajes.");
  if (code === 132000 || code === 132001 || code === 132012) return result(false, `La plantilla de Meta no coincide (${detail}).`);
  if (code === 131056 || code === 130429 || code === 80007 || code === 4 || httpStatus === 429) return result(true, "Límite de envíos de WhatsApp alcanzado; se reintentará.");
  if (httpStatus >= 500 || code === 1 || code === 2 || code === 131000) return result(true, `WhatsApp no respondió correctamente (${detail}).`);
  return result(false, `WhatsApp rechazó el mensaje (${detail}).`);
}

export async function sendWhatsAppMessage(creds: WhatsAppCredentials, msg: OutgoingMessage, fetchImpl: FetchLike = fetch): Promise<SendResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${GRAPH}/${creds.graphVersion}/${encodeURIComponent(creds.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${creds.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildMessagePayload(msg)),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { ok: false, retryable: true, credentialsInvalid: false, error: `Sin conexión con WhatsApp (${e instanceof Error ? e.message : "error de red"}).` };
  }
  const body: unknown = await res.json().catch(() => null);
  const id = (body as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id;
  if (res.ok && id) return { ok: true, messageId: id };
  return classifyGraphError(res.status, body);
}

export type VerifyResult = { ok: true; displayPhone: string; verifiedName: string } | { ok: false; error: string };

/** Comprueba el token y el número contra la API real (lo hace el servidor antes de marcar "conectado"). */
export async function verifyWhatsAppCredentials(creds: WhatsAppCredentials, fetchImpl: FetchLike = fetch): Promise<VerifyResult> {
  let res: Response;
  try {
    res = await fetchImpl(
      `${GRAPH}/${creds.graphVersion}/${encodeURIComponent(creds.phoneNumberId)}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${creds.accessToken}` }, signal: AbortSignal.timeout(15_000) },
    );
  } catch (e) {
    return { ok: false, error: `No se pudo contactar a WhatsApp (${e instanceof Error ? e.message : "error de red"}).` };
  }
  const body = (await res.json().catch(() => null)) as { display_phone_number?: string; verified_name?: string } | null;
  if (res.ok && body?.display_phone_number) {
    return { ok: true, displayPhone: body.display_phone_number, verifiedName: body.verified_name ?? "" };
  }
  return { ok: false, error: classifyGraphError(res.status, body).error };
}

/** Firma X-Hub-Signature-256 de los webhooks de Meta (HMAC-SHA256 del cuerpo crudo con el App Secret). */
export function verifyWebhookSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex"), "hex");
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export interface StatusUpdate {
  messageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  error: string | null;
  at: string | null;
}

/** Extrae los cambios de estado de un webhook de WhatsApp; ignora todo lo demás. */
export function parseStatusWebhook(payload: unknown): StatusUpdate[] {
  const out: StatusUpdate[] = [];
  const entries = (payload as { entry?: unknown[] } | null)?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] }).changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const statuses = (change as { value?: { statuses?: unknown[] } }).value?.statuses;
      if (!Array.isArray(statuses)) continue;
      for (const raw of statuses) {
        const s = raw as { id?: unknown; status?: unknown; timestamp?: unknown; errors?: { title?: string; message?: string; code?: number }[] };
        if (typeof s.id !== "string" || typeof s.status !== "string") continue;
        if (!["sent", "delivered", "read", "failed"].includes(s.status)) continue;
        const ts = Number(s.timestamp);
        const e = s.errors?.[0];
        out.push({
          messageId: s.id,
          status: s.status as StatusUpdate["status"],
          error: e ? `${e.code ?? ""} ${e.title ?? e.message ?? ""}`.trim().slice(0, 480) : null,
          at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : null,
        });
      }
    }
  }
  return out;
}
