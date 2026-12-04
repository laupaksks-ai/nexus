import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env.server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthorizedPayment, isMercadoPagoConfigured, verifyWebhookSignature } from "@/server/billing/mercadopago";
import { syncPreapproval } from "@/server/billing/sync";

/**
 * Mercado Pago webhook. Flow:
 *  1. Verify HMAC signature (x-signature / x-request-id) → 401 otherwise.
 *  2. Store the raw event in payment_events (unique per provider+event id → idempotent).
 *  3. Re-fetch the authoritative state from the Mercado Pago API and reconcile.
 * Nothing in the request body is trusted to grant a plan.
 */
export async function POST(req: NextRequest) {
  if (!isMercadoPagoConfigured()) return NextResponse.json({ error: "billing_not_configured" }, { status: 503 });

  const raw = await req.text();
  if (raw.length > 64_000) return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  let body: { id?: string | number; type?: string; topic?: string; action?: string; data?: { id?: string | number } } = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const sp = req.nextUrl.searchParams;
  const dataId = String(sp.get("data.id") ?? body.data?.id ?? sp.get("id") ?? "").slice(0, 100) || null;
  const type = String(body.type ?? body.topic ?? sp.get("type") ?? sp.get("topic") ?? "").slice(0, 80);

  const valid = verifyWebhookSignature({
    signature: req.headers.get("x-signature"),
    requestId: req.headers.get("x-request-id"),
    dataId,
    secret: serverEnv().MERCADOPAGO_WEBHOOK_SECRET!,
  });
  if (!valid) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });
  if (!dataId) return NextResponse.json({ ok: true, ignored: "no_data_id" });

  const admin = createAdminClient();
  const eventId = String(body.id ?? `${type}:${dataId}:${req.headers.get("x-request-id") ?? ""}`);
  const { data: inserted, error: insErr } = await admin
    .from("payment_events")
    .upsert({ provider: "mercadopago", event_id: eventId, event_type: type || null, payload: body }, { onConflict: "provider,event_id", ignoreDuplicates: true })
    .select("id");
  if (insErr) {
    console.error("[mp-webhook] store failed", insErr);
    return NextResponse.json({ error: "store_failed" }, { status: 500 });
  }
  if (!inserted || inserted.length === 0) return NextResponse.json({ ok: true, duplicate: true });
  const rowId = inserted[0].id;

  try {
    let preapprovalId: string | null = null;
    if (type === "subscription_preapproval" || type === "preapproval") preapprovalId = dataId;
    else if (type === "subscription_authorized_payment") preapprovalId = (await getAuthorizedPayment(dataId)).preapproval_id;

    let result: { orgId: string | null; outcome: string } = { orgId: null, outcome: `ignored:type_${type || "unknown"}` };
    if (preapprovalId) result = await syncPreapproval(preapprovalId);

    await admin.from("payment_events").update({ processed_at: new Date().toISOString(), org_id: result.orgId, error: null }).eq("id", rowId);
    return NextResponse.json({ ok: true, outcome: result.outcome });
  } catch (e) {
    console.error("[mp-webhook] processing failed", e);
    // Allow Mercado Pago to retry: remove the row so the retry isn't treated as a duplicate.
    await admin.from("payment_events").delete().eq("id", rowId);
    return NextResponse.json({ error: "processing_failed" }, { status: 500 });
  }
}
