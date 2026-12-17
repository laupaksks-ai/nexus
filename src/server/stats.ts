import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import type { ProductUnit } from "@/types/domain";

const N = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const NN = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export interface ProductStat {
  id: string;
  name: string;
  unit: ProductUnit;
  category: string | null;
  stock: number;
  sale_price: number;
  quantity: number;
  revenue: number;
  tickets: number;
  last_sale: string | null;
  /** null si el usuario no puede ver costos. */
  profit: number | null;
  margin_pct: number | null;
  share_pct: number;
  daily_qty: number;
  /** Días que alcanza el stock actual al ritmo de venta del período. */
  days_cover: number | null;
}

export interface ProductStats {
  from: string;
  to: string;
  days: number;
  view_cost: boolean;
  products_sold: number;
  products: ProductStat[];
  not_sold: { id: string; name: string; unit: ProductUnit; stock: number; stock_value: number; last_sale: string | null }[];
}

/** Estadísticas por producto del período (public.product_stats). */
export async function getProductStats(ctx: OrgContext, from: string, to: string, limit = 200): Promise<ProductStats> {
  const { data, error } = await ctx.supabase.rpc("product_stats", { p_org: ctx.org.id, p_from: from, p_to: to, p_limit: limit });
  if (error) throw error;
  const r = data as ProductStats;
  return {
    ...r,
    days: N(r.days),
    products_sold: N(r.products_sold),
    products: (r.products ?? []).map((p) => ({
      ...p,
      stock: N(p.stock),
      sale_price: N(p.sale_price),
      quantity: N(p.quantity),
      revenue: N(p.revenue),
      tickets: N(p.tickets),
      profit: NN(p.profit),
      margin_pct: NN(p.margin_pct),
      share_pct: N(p.share_pct),
      daily_qty: N(p.daily_qty),
      days_cover: NN(p.days_cover),
    })),
    not_sold: (r.not_sold ?? []).map((p) => ({ ...p, stock: N(p.stock), stock_value: N(p.stock_value) })),
  };
}
