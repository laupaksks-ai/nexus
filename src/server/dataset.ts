import "server-only";
import { cache } from "react";
import { addMonths, monthKey } from "@/lib/analytics/dates";
import type { BusinessDataset } from "@/lib/analytics/types";
import type { OrgContext } from "@/lib/auth/session";
import { todayISO } from "@/lib/utils";

const PAGE = 1000;
const MAX_ROWS = 50_000;

/**
 * PostgREST caps responses (default 1000 rows); page through results.
 * Queries run with the user's JWT, so RLS scopes them to the active org,
 * and every query ALSO filters by org_id explicitly (defense in depth).
 */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));

/** Loads the analytical dataset for the active organization (default: 36 months). */
export const loadDataset = cache(async (ctx: OrgContext, months = 36): Promise<BusinessDataset> => {
  const { supabase, org } = ctx;
  const today = todayISO();
  const since = `${addMonths(monthKey(today), -(months - 1))}-01`;

  const [transactions, sales, saleItems, products, customers, categories] = await Promise.all([
    fetchAll((a, b) =>
      supabase
        .from("transactions")
        .select("id, type, amount, occurred_on, category_id, customer_id, sale_id")
        .eq("org_id", org.id)
        .gte("occurred_on", since)
        .order("occurred_on")
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("sales")
        .select("id, customer_id, sale_date, status, total, cost_total")
        .eq("org_id", org.id)
        .gte("sale_date", since)
        .order("sale_date")
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("sale_items")
        .select("sale_id, product_id, description, quantity, unit_price, unit_cost, sales!inner(sale_date)")
        .eq("org_id", org.id)
        .gte("sales.sale_date", since)
        .order("id")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("products")
        .select("id, name, sku, unit_cost, sale_price, stock, min_stock, active")
        .eq("org_id", org.id)
        .order("name")
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase.from("customers").select("id, name, email, phone, status, created_at").eq("org_id", org.id).order("name").range(a, b),
    ),
    fetchAll((a, b) => supabase.from("categories").select("id, name, kind").eq("org_id", org.id).range(a, b)),
  ]);

  return {
    today,
    currency: org.currency,
    transactions: transactions.map((t) => ({ ...t, amount: num(t.amount) })),
    sales: sales.map((s) => ({ ...s, total: num(s.total), cost_total: num(s.cost_total) })),
    saleItems: saleItems.map(({ sales: _s, ...i }) => ({
      ...i,
      quantity: num(i.quantity),
      unit_price: num(i.unit_price),
      unit_cost: num(i.unit_cost),
    })),
    products: products.map((p) => ({
      ...p,
      unit_cost: num(p.unit_cost),
      sale_price: num(p.sale_price),
      stock: num(p.stock),
      min_stock: num(p.min_stock),
    })),
    customers,
    categories,
  } as BusinessDataset;
});
