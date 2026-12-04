"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { fail, type ActionResult } from "@/lib/errors";
import { SELF_SERVICE_PLANS } from "@/lib/plans";
import { createAdminClient } from "@/lib/supabase/admin";
import { cancelPreapproval, createPreapproval, isMercadoPagoConfigured, MercadoPagoError } from "@/server/billing/mercadopago";
import { syncPreapproval } from "@/server/billing/sync";
import type { PlanTier } from "@/types/domain";

const planSchema = z.enum(SELF_SERVICE_PLANS as [PlanTier, ...PlanTier[]]);
const NOT_CONFIGURED = "Los pagos todavía no están configurados en este servidor (faltan credenciales de Mercado Pago).";

/**
 * Starts a Mercado Pago subscription checkout. The plan is NOT activated here:
 * it stays "pending" until Mercado Pago reports the preapproval as authorized.
 */
export async function startCheckoutAction(plan: string): Promise<ActionResult<{ url: string }>> {
  try {
    const ctx = await authorize("billing:manage");
    if (ctx.org.is_demo) return { ok: false, error: "La empresa de demostración no puede contratar planes." };
    if (!isMercadoPagoConfigured()) return { ok: false, error: NOT_CONFIGURED };
    const target = planSchema.parse(plan);
    if (target === ctx.plan) return { ok: false, error: "Ya tenés este plan activo." };

    const { data: p, error } = await ctx.supabase.from("plans").select("id, name, price_monthly_ars").eq("id", target).single();
    if (error) throw error;
    const amount = Number(p.price_monthly_ars);
    if (!(amount > 0)) return { ok: false, error: "Este plan no tiene precio configurado." };

    const admin = createAdminClient();
    const { data: sub } = await admin.from("subscriptions").select("pending_provider_subscription_id").eq("org_id", ctx.org.id).single();

    const pre = await createPreapproval({
      orgId: ctx.org.id,
      plan: target,
      planName: p.name,
      amount,
      payerEmail: ctx.user.email,
      backUrl: `${publicEnv().NEXT_PUBLIC_APP_URL}/settings/billing?checkout=return`,
    });
    if (!pre.init_point) return { ok: false, error: "Mercado Pago no devolvió un enlace de pago." };

    const { error: upErr } = await admin
      .from("subscriptions")
      .update({ pending_plan: target, pending_provider_subscription_id: pre.id, pending_since: new Date().toISOString() })
      .eq("org_id", ctx.org.id);
    if (upErr) throw upErr;

    // A previous unfinished checkout is abandoned: cancel it so it can't be paid later.
    const old = sub?.pending_provider_subscription_id;
    if (old && old !== pre.id) await cancelPreapproval(old).catch(() => undefined);

    await ctx.supabase.rpc("log_event", { p_org: ctx.org.id, p_action: "billing.checkout_started", p_entity_type: "subscription", p_entity_id: pre.id, p_metadata: { plan: target } });
    return { ok: true, data: { url: pre.init_point } };
  } catch (e) {
    if (e instanceof MercadoPagoError) return { ok: false, error: `Mercado Pago: ${e.message}` };
    return fail(e);
  }
}

/** Re-reads the real status from Mercado Pago (used when returning from checkout). */
export async function refreshBillingAction(): Promise<ActionResult<{ outcome: string }>> {
  try {
    const ctx = await authorize("billing:manage");
    if (!isMercadoPagoConfigured()) return { ok: false, error: NOT_CONFIGURED };
    const admin = createAdminClient();
    const { data: sub } = await admin.from("subscriptions").select("pending_provider_subscription_id, provider_subscription_id").eq("org_id", ctx.org.id).single();
    const ids = [sub?.pending_provider_subscription_id, sub?.provider_subscription_id].filter(Boolean) as string[];
    let outcome = "sin cambios";
    for (const id of ids) outcome = (await syncPreapproval(id)).outcome;
    revalidatePath("/", "layout");
    return { ok: true, data: { outcome } };
  } catch (e) {
    if (e instanceof MercadoPagoError) return { ok: false, error: `Mercado Pago: ${e.message}` };
    return fail(e);
  }
}

export async function cancelSubscriptionAction(): Promise<ActionResult> {
  try {
    const ctx = await authorize("billing:manage");
    if (!isMercadoPagoConfigured()) return { ok: false, error: NOT_CONFIGURED };
    const admin = createAdminClient();
    const { data: sub } = await admin.from("subscriptions").select("provider_subscription_id").eq("org_id", ctx.org.id).single();
    if (!sub?.provider_subscription_id) return { ok: false, error: "No hay una suscripción paga activa." };
    await cancelPreapproval(sub.provider_subscription_id);
    await syncPreapproval(sub.provider_subscription_id);
    await ctx.supabase.rpc("log_event", { p_org: ctx.org.id, p_action: "billing.cancel_requested", p_entity_type: "subscription", p_entity_id: sub.provider_subscription_id, p_metadata: {} });
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Suscripción cancelada. Tu empresa vuelve al plan Free." };
  } catch (e) {
    if (e instanceof MercadoPagoError) return { ok: false, error: `Mercado Pago: ${e.message}` };
    return fail(e);
  }
}
