import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { cancelPreapproval, getPreapproval, parseReference, type Preapproval } from "./mercadopago";

/**
 * Reconciles our subscription row with the state reported BY THE MERCADO PAGO
 * API for a preapproval id. Never trusts query strings or webhook bodies:
 * those only tell us *which* preapproval to re-fetch.
 *
 * Returns a short description of what changed (for logs).
 */
export async function syncPreapproval(preapprovalId: string): Promise<{ orgId: string | null; outcome: string }> {
  const pre: Preapproval = await getPreapproval(preapprovalId);
  const ref = parseReference(pre.external_reference);
  if (!ref) return { orgId: null, outcome: "ignored:unknown_reference" };

  const admin = createAdminClient();
  const { data: sub, error } = await admin.from("subscriptions").select("*").eq("org_id", ref.orgId).maybeSingle();
  if (error) throw error;
  if (!sub) return { orgId: ref.orgId, outcome: "ignored:no_subscription" };

  const isPending = sub.pending_provider_subscription_id === pre.id;
  const isCurrent = sub.provider_subscription_id === pre.id;
  if (!isPending && !isCurrent) return { orgId: ref.orgId, outcome: "ignored:stale_preapproval" };

  // Defense in depth: the amount charged must match the plan price.
  const { data: plan } = await admin.from("plans").select("id, price_monthly_ars").eq("id", ref.plan).single();
  const amountOk = plan && pre.auto_recurring && Math.abs(Number(pre.auto_recurring.transaction_amount) - Number(plan.price_monthly_ars)) < 0.01;

  const log = (action: string, metadata: Record<string, unknown>) =>
    admin.from("audit_logs").insert({ org_id: ref.orgId, actor_id: null, action, entity_type: "subscription", entity_id: pre.id, metadata });

  if (isPending) {
    if (pre.status === "authorized") {
      if (!amountOk) {
        await log("billing.amount_mismatch", { plan: ref.plan, amount: pre.auto_recurring?.transaction_amount });
        return { orgId: ref.orgId, outcome: "rejected:amount_mismatch" };
      }
      const previous = sub.provider_subscription_id as string | null;
      const { error: upErr } = await admin
        .from("subscriptions")
        .update({
          plan: ref.plan,
          status: "active",
          provider: "mercadopago",
          provider_subscription_id: pre.id,
          pending_plan: null,
          pending_provider_subscription_id: null,
          pending_since: null,
          cancel_at_period_end: false,
          current_period_end: pre.next_payment_date ?? null,
        })
        .eq("org_id", ref.orgId);
      if (upErr) throw upErr;
      await log("billing.plan_activated", { plan: ref.plan });
      // Upgrade/downgrade: stop charging the previous preapproval.
      if (previous && previous !== pre.id) {
        await cancelPreapproval(previous).catch((e) => console.error("[billing] could not cancel previous preapproval", previous, e));
      }
      return { orgId: ref.orgId, outcome: "activated" };
    }
    if (pre.status === "cancelled") {
      await admin
        .from("subscriptions")
        .update({ pending_plan: null, pending_provider_subscription_id: null, pending_since: null })
        .eq("org_id", ref.orgId);
      return { orgId: ref.orgId, outcome: "pending_cancelled" };
    }
    return { orgId: ref.orgId, outcome: `pending:${pre.status}` };
  }

  // Current subscription changed state at Mercado Pago.
  const status = pre.status === "authorized" ? "active" : pre.status === "paused" ? "paused" : pre.status === "cancelled" ? "cancelled" : "pending";
  const patch: Record<string, unknown> = { status, current_period_end: pre.next_payment_date ?? sub.current_period_end };
  if (status === "cancelled") Object.assign(patch, { plan: "free", provider_subscription_id: null, cancel_at_period_end: false });
  const { error: upErr } = await admin.from("subscriptions").update(patch).eq("org_id", ref.orgId);
  if (upErr) throw upErr;
  if (status !== sub.status) await log(`billing.status_${status}`, { plan: sub.plan });
  return { orgId: ref.orgId, outcome: `current:${status}` };
}
