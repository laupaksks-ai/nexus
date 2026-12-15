import "server-only";
import type { TenantContext } from "@/lib/auth/session";

/** ¿Hay una caja abierta? (para avisar al cobrar o gastar en efectivo). */
export async function isCashOpen(ctx: TenantContext): Promise<boolean> {
  const { count } = await ctx.supabase.from("cash_registers").select("id", { count: "exact", head: true }).eq("tenant_id", ctx.tenant.id).is("closed_at", null);
  return (count ?? 0) > 0;
}

/** Medios de pago activos, en el orden configurado. */
export async function getActiveMethods(ctx: TenantContext) {
  const { data, error } = await ctx.supabase.from("payment_methods").select("id, name, kind").eq("tenant_id", ctx.tenant.id).eq("is_active", true).order("sort_order");
  if (error) throw error;
  return data ?? [];
}
