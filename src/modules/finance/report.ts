import { z } from "zod";
import { formatDate } from "@/lib/format";
import type { Bucket } from "./period";

const num = z.coerce.number();

/** Forma de `finance_summary` (jsonb): se valida en vez de confiar en un cast. */
export const financeSummarySchema = z.object({
  revenue: num,
  repairs_revenue: num,
  repairs_delivered: num,
  sales_revenue: num,
  materials_cost: num,
  operating_expenses: num,
  personal_expenses: num,
  estimated_profit: num,
  collected: num,
  receivable: num,
});
export type FinanceSummary = z.infer<typeof financeSummarySchema>;

/** Forma de `finance_breakdown`. */
export const financeBreakdownSchema = z.object({
  collected_by_method: z.array(z.object({ name: z.string(), kind: z.string(), amount: num, payments: num })),
  expenses_by_category: z.array(z.object({ category: z.string(), scope: z.string(), amount: num, entries: num })),
  by_service: z.array(z.object({ service_type: z.string(), orders: num, revenue: num, materials: num, profit: num })),
  top_products: z.array(z.object({ name: z.string(), quantity: num, revenue: num, cost: num })),
});
export type FinanceBreakdown = z.infer<typeof financeBreakdownSchema>;

/** Variación porcentual contra el período anterior (null si no hay base para comparar). */
export function delta(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

const MONTH = new Intl.DateTimeFormat("es-AR", { month: "short", year: "numeric", timeZone: "UTC" });

/** Etiqueta del eje según el agrupamiento. `bucket` es YYYY-MM-DD. */
export function bucketLabel(bucket: string, kind: Bucket): string {
  if (kind === "month") return MONTH.format(new Date(`${bucket}T12:00:00Z`));
  const short = formatDate(bucket).replace(/\s?\d{4}$/, "").replace(/ de$/, "");
  return kind === "week" ? `Sem. ${short}` : short;
}
