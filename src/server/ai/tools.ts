import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { addMonths, daysBetween, monthKey, PERIOD_LABELS, resolvePeriod, type DateRange } from "@/lib/analytics/dates";
import { customerInsights, SEGMENT_LABELS } from "@/lib/analytics/customers";
import { forecastSeries } from "@/lib/analytics/forecast";
import { categoryBreakdown, monthlySeries, pctChange, summarizePeriod } from "@/lib/analytics/kpis";
import { detectOpportunities } from "@/lib/analytics/opportunities";
import { deadStock, productPerformance, stockAlerts } from "@/lib/analytics/products";
import type { BusinessDataset } from "@/lib/analytics/types";

const periodEnum = z.enum(["this_month", "last_month", "last_30", "last_90", "this_year", "last_12m"]);
const dateRe = /^\d{4}-\d{2}-\d{2}$/;

const periodInput = z.object({
  period: periodEnum.optional().describe("Período predefinido. Por defecto this_month."),
  from: z.string().regex(dateRe).optional().describe("Fecha inicial YYYY-MM-DD (alternativa a period)."),
  to: z.string().regex(dateRe).optional().describe("Fecha final YYYY-MM-DD (alternativa a period)."),
});

function resolve(ds: BusinessDataset, input: z.infer<typeof periodInput>): { current: DateRange; previous: DateRange; label: string } {
  if (input.from && input.to && input.from <= input.to) {
    const days = daysBetween(input.from, input.to) + 1;
    const prevTo = new Date(`${input.from}T12:00:00`);
    prevTo.setDate(prevTo.getDate() - 1);
    const prevFrom = new Date(prevTo);
    prevFrom.setDate(prevFrom.getDate() - (days - 1));
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    return { current: { from: input.from, to: input.to }, previous: { from: iso(prevFrom), to: iso(prevTo) }, label: `${input.from} a ${input.to}` };
  }
  const preset = input.period ?? "this_month";
  const r = resolvePeriod(preset, ds.today);
  return { ...r, label: PERIOD_LABELS[preset] };
}

const r2 = (n: number | null) => (n === null ? null : Math.round(n * 1000) / 1000);

/**
 * Read-only analytical tools. They operate exclusively on the dataset loaded
 * for the active organization through the user's RLS-scoped client, so the
 * model can only see data this user is authorized to see.
 */
export function buildTools(ds: BusinessDataset) {
  const currency = ds.currency;

  return {
    get_business_summary: tool({
      description:
        "KPIs del negocio para un período y el período anterior equivalente: facturación (ingresos), gastos, ganancia neta, margen, cantidad de ventas, ticket promedio, ganancia bruta y clientes activos.",
      inputSchema: periodInput,
      execute: async (input) => {
        const { current, previous, label } = resolve(ds, input);
        const cur = summarizePeriod(ds.transactions, ds.sales, current);
        const prev = summarizePeriod(ds.transactions, ds.sales, previous);
        return {
          currency,
          period: { label, ...current },
          previous_period: previous,
          current: cur,
          previous: prev,
          change_pct: {
            revenue: r2(pctChange(cur.revenue, prev.revenue)),
            expenses: r2(pctChange(cur.expenses, prev.expenses)),
            net: r2(pctChange(cur.net, prev.net)),
            sales_count: r2(pctChange(cur.salesCount, prev.salesCount)),
          },
          definitions: "revenue = suma de ingresos registrados; expenses = suma de gastos; net = revenue - expenses (base caja); grossProfit = ventas - costo de mercadería vendida.",
        };
      },
    }),

    get_monthly_trend: tool({
      description: "Serie mensual de ingresos, gastos, resultado neto y cantidad de ventas (hasta 36 meses).",
      inputSchema: z.object({ months: z.number().int().min(2).max(36).default(12) }),
      execute: async ({ months }) => ({ currency, today: ds.today, series: monthlySeries(ds.transactions, ds.sales, monthKey(ds.today), months), note: "El mes actual está incompleto." }),
    }),

    get_product_performance: tool({
      description: "Rentabilidad por producto en un período: unidades, ingresos, costo, ganancia bruta, margen y días de stock. Útil para encontrar los más vendidos, más rentables o menos rentables.",
      inputSchema: periodInput.extend({
        sort_by: z.enum(["revenue", "gross_profit", "margin_asc", "units"]).default("revenue"),
        limit: z.number().int().min(1).max(50).default(10),
      }),
      execute: async (input) => {
        const { current, label } = resolve(ds, input);
        const days = daysBetween(current.from, current.to) + 1;
        let rows = productPerformance(ds.saleItems, ds.sales, ds.products, current, days);
        if (input.sort_by === "gross_profit") rows = rows.sort((a, b) => b.grossProfit - a.grossProfit);
        if (input.sort_by === "units") rows = rows.sort((a, b) => b.units - a.units);
        if (input.sort_by === "margin_asc") rows = rows.filter((r) => r.marginPct !== null).sort((a, b) => a.marginPct! - b.marginPct!);
        return {
          currency,
          period: { label, ...current },
          products_with_sales: rows.length,
          rows: rows.slice(0, input.limit).map((r) => ({ ...r, marginPct: r2(r.marginPct), listMarginPct: r2(r.listMarginPct), daysOfStock: r.daysOfStock === null ? null : Math.round(r.daysOfStock) })),
        };
      },
    }),

    get_expense_breakdown: tool({
      description: "Gastos (o ingresos) por categoría en un período, comparados con el período anterior.",
      inputSchema: periodInput.extend({ type: z.enum(["expense", "income"]).default("expense") }),
      execute: async (input) => {
        const { current, previous, label } = resolve(ds, input);
        const now = categoryBreakdown(ds.transactions, ds.categories, input.type, current);
        const before = new Map(categoryBreakdown(ds.transactions, ds.categories, input.type, previous).map((c) => [c.categoryId, c.total]));
        return {
          currency,
          period: { label, ...current },
          previous_period: previous,
          categories: now.map((c) => ({
            name: c.name,
            total: c.total,
            share: r2(c.share),
            previous_total: before.get(c.categoryId) ?? 0,
            change_pct: r2(pctChange(c.total, before.get(c.categoryId) ?? 0)),
          })),
        };
      },
    }),

    get_customer_insights: tool({
      description:
        "Clientes con su historial: compras, total gastado, última compra, segmento (frecuente, nuevo, ocasional, en_riesgo, inactivo, sin_compras) y señal de recompra. Para preguntas como qué clientes dejaron de comprar o quiénes podrían volver a comprar.",
      inputSchema: z.object({
        segment: z.enum(["frecuente", "nuevo", "ocasional", "en_riesgo", "inactivo", "sin_compras", "recompra", "todos"]).default("todos"),
        sort_by: z.enum(["total_spent", "days_since_last", "repurchase_score"]).default("total_spent"),
        limit: z.number().int().min(1).max(50).default(15),
      }),
      execute: async ({ segment, sort_by, limit }) => {
        let rows = customerInsights(ds.customers, ds.sales, ds.today);
        const counts: Record<string, number> = {};
        for (const r of rows) counts[SEGMENT_LABELS[r.segment]] = (counts[SEGMENT_LABELS[r.segment]] ?? 0) + 1;
        if (segment === "recompra") rows = rows.filter((r) => r.repurchase);
        else if (segment !== "todos") rows = rows.filter((r) => r.segment === segment);
        if (sort_by === "total_spent") rows.sort((a, b) => b.totalSpent - a.totalSpent);
        if (sort_by === "days_since_last") rows.sort((a, b) => (b.daysSinceLast ?? -1) - (a.daysSinceLast ?? -1));
        if (sort_by === "repurchase_score") rows.sort((a, b) => (b.repurchase?.score ?? 0) - (a.repurchase?.score ?? 0));
        return {
          currency,
          today: ds.today,
          total_customers: ds.customers.length,
          segment_counts: counts,
          matching: rows.length,
          rows: rows.slice(0, limit).map((r) => ({
            name: r.name,
            orders: r.orders,
            total_spent: r.totalSpent,
            last_purchase: r.lastPurchase,
            days_since_last: r.daysSinceLast,
            avg_interval_days: r.avgIntervalDays === null ? null : Math.round(r.avgIntervalDays),
            segment: SEGMENT_LABELS[r.segment],
            repurchase: r.repurchase,
          })),
        };
      },
    }),

    get_inventory_status: tool({
      description: "Estado del inventario: productos con stock bajo o agotado, stock inmovilizado sin ventas en 90 días y valor del stock.",
      inputSchema: z.object({}),
      execute: async () => {
        const active = ds.products.filter((p) => p.active);
        return {
          currency,
          active_products: active.length,
          stock_value_at_cost: Math.round(active.reduce((a, p) => a + p.stock * p.unit_cost, 0) * 100) / 100,
          low_or_out_of_stock: stockAlerts(ds.products),
          dead_stock_90d: deadStock(ds.products, ds.saleItems, ds.sales, ds.today, 90).slice(0, 15),
        };
      },
    }),

    get_opportunities: tool({
      description: "Oportunidades y alertas detectadas por reglas (demanda en alza, márgenes bajos, gastos que aumentaron, clientes inactivos, recompras, tendencia, stock). Cada una incluye su evidencia.",
      inputSchema: z.object({}),
      execute: async () => ({ items: detectOpportunities(ds).map(({ href: _h, ...o }) => o) }),
    }),

    get_forecast: tool({
      description: "Estimación estadística de ingresos o gastos para los próximos meses con rango del 80%, método, confianza y limitaciones. Son ESTIMACIONES.",
      inputSchema: z.object({ metric: z.enum(["income", "expenses"]), horizon: z.number().int().min(1).max(12).default(3) }),
      execute: async ({ metric, horizon }) => {
        const lastComplete = addMonths(monthKey(ds.today), -1);
        const series = monthlySeries(ds.transactions, ds.sales, lastComplete, 36).map((p) => ({ month: p.month, value: metric === "income" ? p.income : p.expenses }));
        const f = forecastSeries(series, horizon);
        if (!f.ok) return { available: false, reason: f.reason };
        return { available: true, currency, metric, method: f.methodLabel, confidence: f.confidence, r2: r2(f.r2), months_used: f.n, slope_per_month: f.slopePerMonth, points: f.points, limitations: f.limitations };
      },
    }),
  };
}
