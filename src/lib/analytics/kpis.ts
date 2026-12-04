import { inRange, lastNMonths, monthKey, type DateRange } from "./dates";
import type { CategoryRow, SaleRow, TxRow } from "./types";

export interface PeriodSummary {
  revenue: number; // all income transactions
  expenses: number; // all expense transactions
  net: number; // revenue - expenses (cash basis)
  netMargin: number | null; // net / revenue
  salesCount: number; // completed sales
  salesTotal: number;
  grossProfit: number; // sales total - cost of goods sold
  grossMargin: number | null;
  avgTicket: number | null;
  activeCustomers: number; // distinct customers with a completed sale in range
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function summarizePeriod(txs: TxRow[], sales: SaleRow[], range: DateRange): PeriodSummary {
  let revenue = 0;
  let expenses = 0;
  for (const t of txs) {
    if (!inRange(t.occurred_on, range)) continue;
    if (t.type === "income") revenue += t.amount;
    else expenses += t.amount;
  }
  const completed = sales.filter((s) => s.status === "completed" && inRange(s.sale_date, range));
  const salesTotal = completed.reduce((a, s) => a + s.total, 0);
  const cogs = completed.reduce((a, s) => a + s.cost_total, 0);
  const customers = new Set(completed.map((s) => s.customer_id).filter(Boolean));
  const net = revenue - expenses;
  return {
    revenue: round2(revenue),
    expenses: round2(expenses),
    net: round2(net),
    netMargin: revenue > 0 ? net / revenue : null,
    salesCount: completed.length,
    salesTotal: round2(salesTotal),
    grossProfit: round2(salesTotal - cogs),
    grossMargin: salesTotal > 0 ? (salesTotal - cogs) / salesTotal : null,
    avgTicket: completed.length > 0 ? round2(salesTotal / completed.length) : null,
    activeCustomers: customers.size,
  };
}

/** Relative change; null when the base is zero (avoid misleading infinities). */
export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

export interface MonthlyPoint {
  month: string; // YYYY-MM
  income: number;
  expenses: number;
  net: number;
  sales: number; // completed sales count
}

export function monthlySeries(txs: TxRow[], sales: SaleRow[], endMonth: string, months: number): MonthlyPoint[] {
  const keys = lastNMonths(endMonth, months);
  const map = new Map<string, MonthlyPoint>(keys.map((k) => [k, { month: k, income: 0, expenses: 0, net: 0, sales: 0 }]));
  for (const t of txs) {
    const p = map.get(monthKey(t.occurred_on));
    if (!p) continue;
    if (t.type === "income") p.income += t.amount;
    else p.expenses += t.amount;
  }
  for (const s of sales) {
    if (s.status !== "completed") continue;
    const p = map.get(monthKey(s.sale_date));
    if (p) p.sales += 1;
  }
  return keys.map((k) => {
    const p = map.get(k)!;
    return { ...p, income: round2(p.income), expenses: round2(p.expenses), net: round2(p.income - p.expenses) };
  });
}

export interface CategoryBreakdown {
  categoryId: string | null;
  name: string;
  total: number;
  share: number;
}

export function categoryBreakdown(
  txs: TxRow[],
  categories: CategoryRow[],
  type: "income" | "expense",
  range: DateRange,
): CategoryBreakdown[] {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const totals = new Map<string | null, number>();
  let all = 0;
  for (const t of txs) {
    if (t.type !== type || !inRange(t.occurred_on, range)) continue;
    totals.set(t.category_id, (totals.get(t.category_id) ?? 0) + t.amount);
    all += t.amount;
  }
  return [...totals.entries()]
    .map(([id, total]) => ({
      categoryId: id,
      name: id ? (names.get(id) ?? "Sin categoría") : "Sin categoría",
      total: round2(total),
      share: all > 0 ? total / all : 0,
    }))
    .sort((a, b) => b.total - a.total);
}
