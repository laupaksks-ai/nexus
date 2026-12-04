import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env.server";

/**
 * Minimal Mercado Pago REST client (Suscripciones / "preapproval").
 * Docs: https://www.mercadopago.com.ar/developers/es/reference/subscriptions
 * The access token never leaves the server.
 */
const API = "https://api.mercadopago.com";

export type PreapprovalStatus = "pending" | "authorized" | "paused" | "cancelled";

export interface Preapproval {
  id: string;
  status: PreapprovalStatus;
  external_reference: string | null;
  payer_email?: string;
  init_point?: string;
  next_payment_date?: string | null;
  reason?: string;
  auto_recurring?: { transaction_amount: number; currency_id: string };
}

export class MercadoPagoError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function isMercadoPagoConfigured() {
  const env = serverEnv();
  return Boolean(env.MERCADOPAGO_ACCESS_TOKEN && env.MERCADOPAGO_WEBHOOK_SECRET && env.SUPABASE_SERVICE_ROLE_KEY);
}

async function mp<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = serverEnv().MERCADOPAGO_ACCESS_TOKEN;
  if (!token) throw new MercadoPagoError("Mercado Pago no está configurado.", 503);
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...init.headers },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("[mercadopago]", path, res.status, body?.message ?? body);
    throw new MercadoPagoError(typeof body?.message === "string" ? body.message : `Error ${res.status} de Mercado Pago`, res.status);
  }
  return body as T;
}

/** External reference format: "<orgId>:<plan>" — validated on the way back. */
export function buildReference(orgId: string, plan: string) {
  return `${orgId}:${plan}`;
}
export function parseReference(ref: string | null | undefined): { orgId: string; plan: string } | null {
  const m = /^([0-9a-f-]{36}):(pro|business)$/.exec(ref ?? "");
  return m ? { orgId: m[1], plan: m[2] } : null;
}

export function createPreapproval(input: { orgId: string; plan: string; planName: string; amount: number; payerEmail: string; backUrl: string }) {
  return mp<Preapproval>("/preapproval", {
    method: "POST",
    body: JSON.stringify({
      reason: `NEXUS ${input.planName} — suscripción mensual`,
      external_reference: buildReference(input.orgId, input.plan),
      payer_email: input.payerEmail,
      back_url: input.backUrl,
      status: "pending",
      auto_recurring: {
        frequency: 1,
        frequency_type: "months",
        transaction_amount: input.amount,
        currency_id: serverEnv().MERCADOPAGO_CURRENCY,
      },
    }),
  });
}

export function getPreapproval(id: string) {
  return mp<Preapproval>(`/preapproval/${encodeURIComponent(id)}`);
}

export function cancelPreapproval(id: string) {
  return mp<Preapproval>(`/preapproval/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ status: "cancelled" }) });
}

export function getAuthorizedPayment(id: string) {
  return mp<{ id: number; preapproval_id: string; status: string }>(`/authorized_payments/${encodeURIComponent(id)}`);
}

/**
 * Verifies the `x-signature` header of a Mercado Pago webhook.
 * Manifest: "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" signed with
 * HMAC-SHA256 using the webhook secret. Rejects timestamps older than 10 min.
 */
export function verifyWebhookSignature(opts: {
  signature: string | null;
  requestId: string | null;
  dataId: string | null;
  secret: string;
  now?: number;
}): boolean {
  const { signature, requestId, dataId, secret } = opts;
  if (!signature) return false;
  const parts = Object.fromEntries(
    signature.split(",").map((p) => {
      const [k, ...v] = p.trim().split("=");
      return [k, v.join("=")];
    }),
  );
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1 || !/^[0-9a-f]+$/i.test(v1)) return false;

  const tsMs = ts.length > 10 ? Number(ts) : Number(ts) * 1000;
  if (!Number.isFinite(tsMs) || Math.abs((opts.now ?? Date.now()) - tsMs) > 10 * 60 * 1000) return false;

  let manifest = "";
  if (dataId) manifest += `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${ts};`;

  const expected = createHmac("sha256", secret).update(manifest).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(v1.toLowerCase(), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}
