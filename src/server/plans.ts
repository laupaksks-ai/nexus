import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import type { Plan } from "@/types/domain";

export async function listPlans(ctx: Pick<OrgContext, "supabase">): Promise<Plan[]> {
  const { data, error } = await ctx.supabase.from("plans").select("*").order("sort_order");
  if (error) throw error;
  return (data ?? []).map((p) => ({ ...p, price_monthly_ars: Number(p.price_monthly_ars) })) as Plan[];
}

export async function currentPlan(ctx: OrgContext): Promise<Plan | null> {
  const plans = await listPlans(ctx);
  return plans.find((p) => p.id === ctx.plan) ?? null;
}

/** Feature flags are stored per plan in the database (plans.features). */
export async function planHasFeature(ctx: OrgContext, feature: string): Promise<boolean> {
  const plan = await currentPlan(ctx);
  return Boolean(plan?.features?.[feature]);
}

export interface UsageRow {
  metric: string;
  used: number;
  max_value: number | null;
}

export async function orgUsage(ctx: OrgContext): Promise<UsageRow[]> {
  const { data, error } = await ctx.supabase.rpc("org_usage", { p_org: ctx.org.id });
  if (error) throw error;
  return ((data ?? []) as UsageRow[]).map((r) => ({ ...r, used: Number(r.used) }));
}
