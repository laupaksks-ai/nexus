import "server-only";
import type { OrgContext } from "@/lib/auth/session";

/** Lightweight id/name lists for selects (capped). */
export async function customerOptions(ctx: OrgContext) {
  const { data } = await ctx.supabase.from("customers").select("id, name").eq("org_id", ctx.org.id).eq("status", "active").order("name").limit(1000);
  return data ?? [];
}

export async function productOptions(ctx: OrgContext) {
  const { data } = await ctx.supabase
    .from("products")
    .select("id, name, sku, sale_price, stock, unit")
    .eq("org_id", ctx.org.id)
    .eq("active", true)
    .order("name")
    .limit(2000);
  return (data ?? []).map((p) => ({ ...p, sale_price: Number(p.sale_price), stock: Number(p.stock) }));
}
