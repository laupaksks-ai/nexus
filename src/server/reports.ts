import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import type { InventoryOverview, SalesReport } from "@/types/domain";

/** Números que vienen de Postgres como string (numeric) → number. */
const N = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

function normalizeReport(raw: Record<string, unknown>): SalesReport {
  const r = raw as unknown as SalesReport;
  return {
    ...r,
    sales_total: N(r.sales_total),
    sales_count: N(r.sales_count),
    avg_ticket: N(r.avg_ticket),
    cost_total: N(r.cost_total),
    gross_profit: N(r.gross_profit),
    discount_total: N(r.discount_total),
    items_sold: N(r.items_sold),
    cancelled_count: N(r.cancelled_count),
    income_total: N(r.income_total),
    expense_total: N(r.expense_total),
    operating_expense_total: N(r.operating_expense_total),
    by_day: (r.by_day ?? []).map((d) => ({ date: d.date, total: N(d.total), count: N(d.count), profit: N(d.profit) })),
    by_hour: (r.by_hour ?? []).map((d) => ({ hour: N(d.hour), total: N(d.total), count: N(d.count) })),
    by_weekday: (r.by_weekday ?? []).map((d) => ({ dow: N(d.dow), total: N(d.total), count: N(d.count) })),
    by_method: (r.by_method ?? []).map((d) => ({ ...d, total: N(d.total), count: N(d.count) })),
    by_category: (r.by_category ?? []).map((d) => ({ ...d, total: N(d.total), profit: N(d.profit) })),
    top_products: (r.top_products ?? []).map((d) => ({ ...d, quantity: N(d.quantity), total: N(d.total), profit: N(d.profit) })),
    expenses_by_category: (r.expenses_by_category ?? []).map((d) => ({ ...d, total: N(d.total) })),
  };
}

/** Reporte de ventas y finanzas del período (datos reales de la base). */
export async function getSalesReport(ctx: OrgContext, from: string, to: string): Promise<SalesReport> {
  const { data, error } = await ctx.supabase.rpc("sales_report", { p_org: ctx.org.id, p_from: from, p_to: to });
  if (error) throw error;
  return normalizeReport(data as Record<string, unknown>);
}

export async function getInventoryOverview(ctx: OrgContext, limit = 50): Promise<InventoryOverview> {
  const { data, error } = await ctx.supabase.rpc("inventory_overview", { p_org: ctx.org.id, p_limit: limit });
  if (error) throw error;
  const r = data as InventoryOverview;
  return {
    ...r,
    active_products: N(r.active_products),
    low_stock_count: N(r.low_stock_count),
    out_of_stock_count: N(r.out_of_stock_count),
    stock_units: N(r.stock_units),
    stock_value_sale: N(r.stock_value_sale),
    stock_value_cost: r.stock_value_cost === null ? null : N(r.stock_value_cost),
    low_stock: r.low_stock.map((p) => ({ ...p, stock: N(p.stock), min_stock: N(p.min_stock) })),
    expiring: r.expiring.map((p) => ({ ...p, quantity: N(p.quantity), days_left: N(p.days_left) })),
    no_movement: r.no_movement.map((p) => ({ ...p, stock: N(p.stock) })),
  };
}

export interface OpenCash {
  id: string;
  number: number;
  register: string;
  opened_at: string;
  expected: number;
}

/** Sesiones de caja abiertas con el efectivo esperado en el cajón. */
export async function getOpenCash(ctx: OrgContext): Promise<OpenCash[]> {
  const { data } = await ctx.supabase
    .from("cash_sessions")
    .select("id, number, opened_at, cash_registers(name)")
    .eq("org_id", ctx.org.id)
    .eq("status", "open")
    .order("opened_at");
  const rows = (data ?? []) as unknown as { id: string; number: number; opened_at: string; cash_registers: { name: string } | null }[];
  return Promise.all(
    rows.map(async (s) => {
      const { data: v } = await ctx.supabase.rpc("cash_expected", { p_session: s.id });
      return { id: s.id, number: N(s.number), register: s.cash_registers?.name ?? "Caja", opened_at: s.opened_at, expected: N(v) };
    }),
  );
}

export const orgToday = (ctx: OrgContext) => todayIn(ctx.org.timezone);
