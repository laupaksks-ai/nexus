import { timingSafeEqual } from "node:crypto";
import { serverEnv } from "@/lib/env.server";
import { createServiceClient } from "@/lib/supabase/service";
import { parseStatusWebhook, verifyWebhookSignature } from "@/server/integrations/whatsapp";

/**
 * Webhook de WhatsApp Cloud API: estados de entrega (enviado, entregado, leído,
 * fallido). GET = verificación de la suscripción; POST = eventos firmados con
 * el App Secret (X-Hub-Signature-256). Ver docs/INTEGRACIONES.md.
 */

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(request: Request) {
  const token = serverEnv().WHATSAPP_VERIFY_TOKEN;
  const params = new URL(request.url).searchParams;
  if (!token) return new Response("WHATSAPP_VERIFY_TOKEN no está configurado", { status: 503 });
  if (params.get("hub.mode") === "subscribe" && safeEqual(params.get("hub.verify_token") ?? "", token)) {
    return new Response(params.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const env = serverEnv();
  const service = createServiceClient();
  if (!env.WHATSAPP_APP_SECRET || !service) return new Response("Webhook no configurado", { status: 503 });

  const raw = await request.text();
  if (!verifyWebhookSignature(raw, request.headers.get("x-hub-signature-256"), env.WHATSAPP_APP_SECRET)) {
    return new Response("Firma inválida", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }
  for (const s of parseStatusWebhook(payload)) {
    const { error } = await service.rpc("record_message_status", { p_provider_message_id: s.messageId, p_status: s.status, p_error: s.error, p_at: s.at ?? undefined });
    if (error) {
      console.error("[whatsapp] record_message_status", error.message);
      return new Response("Error", { status: 500 }); // Meta reintenta
    }
  }
  return new Response("OK", { status: 200 });
}
