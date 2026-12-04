import { formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { addDays, addMonths, monthEnd, monthKey } from "./dates";
import { customerInsights } from "./customers";
import { categoryBreakdown, monthlySeries, pctChange } from "./kpis";
import { deadStock, productPerformance, stockAlerts } from "./products";
import type { BusinessDataset } from "./types";

export type OpportunityKind =
  | "high_demand"
  | "low_margin"
  | "negative_margin"
  | "expense_increase"
  | "inactive_customers"
  | "repurchase"
  | "revenue_trend"
  | "low_stock"
  | "dead_stock";

export type Severity = "high" | "medium" | "low" | "positive";

export interface Evidence {
  label: string;
  value: string;
}

export interface Opportunity {
  id: string;
  kind: OpportunityKind;
  severity: Severity;
  title: string;
  summary: string;
  evidence: Evidence[];
  recommendation: string;
  /** Deep link to the module where the user can act. */
  href?: string;
}

export const KIND_LABELS: Record<OpportunityKind, string> = {
  high_demand: "Demanda en alza",
  low_margin: "Margen bajo",
  negative_margin: "Venta a pérdida",
  expense_increase: "Aumento de gastos",
  inactive_customers: "Clientes inactivos",
  repurchase: "Posible recompra",
  revenue_trend: "Tendencia de facturación",
  low_stock: "Stock bajo",
  dead_stock: "Stock inmovilizado",
};

export interface OpportunityOptions {
  lowMarginThreshold?: number; // default 20%
  demandGrowthThreshold?: number; // default 25%
  expenseIncreaseThreshold?: number; // default 30%
}

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, positive: 2, low: 3 };

/**
 * Rule-based opportunity detection. Every rule only fires on observed data
 * and attaches the figures that justify it (no invented numbers).
 */
export function detectOpportunities(ds: BusinessDataset, opts: OpportunityOptions = {}): Opportunity[] {
  const lowMargin = opts.lowMarginThreshold ?? 0.2;
  const growthThreshold = opts.demandGrowthThreshold ?? 0.25;
  const expenseThreshold = opts.expenseIncreaseThreshold ?? 0.3;
  const money = (n: number) => formatMoney(n, ds.currency);
  const today = ds.today;
  const out: Opportunity[] = [];

  const last30 = { from: addDays(today, -29), to: today };
  const prev30 = { from: addDays(today, -59), to: addDays(today, -30) };
  const last90 = { from: addDays(today, -89), to: today };

  // 1) Products with rising demand (last 30 vs previous 30 days)
  const perfNow = productPerformance(ds.saleItems, ds.sales, ds.products, last30, 30);
  const perfPrev = new Map(productPerformance(ds.saleItems, ds.sales, ds.products, prev30, 30).map((p) => [p.productId, p]));
  for (const p of perfNow) {
    const prev = perfPrev.get(p.productId);
    const prevUnits = prev?.units ?? 0;
    const growth = pctChange(p.units, prevUnits);
    if (p.units >= 5 && prevUnits >= 2 && growth !== null && growth >= growthThreshold) {
      out.push({
        id: `high_demand:${p.productId}`,
        kind: "high_demand",
        severity: "positive",
        title: `${p.name}: demanda en aumento`,
        summary: `Las unidades vendidas crecieron ${formatPercent(growth, 0)} respecto de los 30 días anteriores.`,
        evidence: [
          { label: "Unidades últimos 30 días", value: formatNumber(p.units) },
          { label: "Unidades 30 días previos", value: formatNumber(prevUnits) },
          { label: "Ingresos últimos 30 días", value: money(p.revenue) },
          ...(p.daysOfStock !== null ? [{ label: "Días de stock al ritmo actual", value: formatNumber(p.daysOfStock, 0) }] : []),
        ],
        recommendation:
          p.daysOfStock !== null && p.daysOfStock < 21
            ? "Reponé stock pronto para no perder ventas y evaluá un ajuste de precio si la demanda se sostiene."
            : "Destacalo en tus canales de venta y considerá combos con productos complementarios.",
        href: `/inventory/${p.productId}`,
      });
    }
  }

  // 2) Low / negative margins (last 90 days, products actually sold)
  const perf90 = productPerformance(ds.saleItems, ds.sales, ds.products, last90, 90);
  const totalRevenue90 = perf90.reduce((a, p) => a + p.revenue, 0);
  for (const p of perf90) {
    if (p.marginPct === null || p.revenue <= 0) continue;
    if (p.marginPct < 0) {
      out.push({
        id: `negative_margin:${p.productId}`,
        kind: "negative_margin",
        severity: "high",
        title: `${p.name} se vende por debajo del costo`,
        summary: `En los últimos 90 días este producto generó una pérdida bruta de ${money(Math.abs(p.grossProfit))}.`,
        evidence: [
          { label: "Ingresos (90 días)", value: money(p.revenue) },
          { label: "Costo de lo vendido", value: money(p.cost) },
          { label: "Margen bruto", value: formatPercent(p.marginPct) },
        ],
        recommendation: "Revisá el precio de venta o el costo de compra: cada unidad vendida resta rentabilidad.",
        href: `/inventory/${p.productId}`,
      });
    } else if (p.marginPct < lowMargin && totalRevenue90 > 0 && p.revenue / totalRevenue90 >= 0.03) {
      out.push({
        id: `low_margin:${p.productId}`,
        kind: "low_margin",
        severity: "medium",
        title: `${p.name}: margen bajo`,
        summary: `Representa ${formatPercent(p.revenue / totalRevenue90)} de las ventas de productos pero deja solo ${formatPercent(p.marginPct)} de margen bruto.`,
        evidence: [
          { label: "Ingresos (90 días)", value: money(p.revenue) },
          { label: "Ganancia bruta", value: money(p.grossProfit) },
          { label: "Margen bruto", value: formatPercent(p.marginPct) },
          { label: "Umbral configurado", value: formatPercent(lowMargin, 0) },
        ],
        recommendation: "Evaluá aumentar el precio, negociar el costo con proveedores o promocionar alternativas más rentables.",
        href: `/inventory/${p.productId}`,
      });
    }
  }

  // 3) Expense categories that increased (last complete month vs avg of 3 previous)
  const curMonth = monthKey(today);
  const lastComplete = addMonths(curMonth, -1);
  const lastRange = { from: `${lastComplete}-01`, to: monthEnd(lastComplete) };
  const baseRange = { from: `${addMonths(lastComplete, -3)}-01`, to: monthEnd(addMonths(lastComplete, -1)) };
  const lastByCat = categoryBreakdown(ds.transactions, ds.categories, "expense", lastRange);
  const baseByCat = new Map(categoryBreakdown(ds.transactions, ds.categories, "expense", baseRange).map((c) => [c.categoryId, c]));
  for (const c of lastByCat) {
    const base = baseByCat.get(c.categoryId);
    if (!base) continue;
    const avg = base.total / 3;
    const change = pctChange(c.total, avg);
    if (avg > 0 && change !== null && change >= expenseThreshold && c.total - avg > 0) {
      out.push({
        id: `expense_increase:${c.categoryId ?? "none"}`,
        kind: "expense_increase",
        severity: change >= 0.6 ? "high" : "medium",
        title: `Gastos en "${c.name}" aumentaron ${formatPercent(change, 0)}`,
        summary: `El último mes completo se gastaron ${money(c.total)} frente a un promedio de ${money(avg)} en los 3 meses previos.`,
        evidence: [
          { label: `Gasto ${lastComplete}`, value: money(c.total) },
          { label: "Promedio 3 meses previos", value: money(avg) },
          { label: "Diferencia", value: money(c.total - avg) },
        ],
        recommendation: "Revisá los movimientos de esta categoría para identificar gastos extraordinarios o aumentos de proveedores.",
        href: `/finance?type=expense${c.categoryId ? `&category=${c.categoryId}` : ""}`,
      });
    }
  }

  // 4) Customers: inactive valuable ones & repurchase candidates
  const insights = customerInsights(ds.customers, ds.sales, today);
  const lost = insights.filter((c) => (c.segment === "inactivo" || c.segment === "en_riesgo") && c.orders >= 2);
  if (lost.length > 0) {
    const value = lost.reduce((a, c) => a + c.totalSpent, 0);
    const top = [...lost].sort((a, b) => b.totalSpent - a.totalSpent).slice(0, 3);
    out.push({
      id: "inactive_customers",
      kind: "inactive_customers",
      severity: lost.length >= 5 ? "high" : "medium",
      title: `${lost.length} cliente${lost.length === 1 ? "" : "s"} recurrente${lost.length === 1 ? "" : "s"} dejaron de comprar`,
      summary: `Clientes con 2 o más compras que superaron su ritmo habitual. Históricamente gastaron ${money(value)}.`,
      evidence: [
        { label: "Clientes afectados", value: String(lost.length) },
        { label: "Gasto histórico acumulado", value: money(value) },
        ...top.map((c) => ({ label: c.name, value: `${c.daysSinceLast} días sin comprar · ${money(c.totalSpent)}` })),
      ],
      recommendation: "Contactalos con una oferta personalizada o consultales si tuvieron algún inconveniente.",
      href: "/customers?segment=inactivo",
    });
  }
  const due = insights.filter((c) => c.repurchase && c.repurchase.score >= 50).sort((a, b) => b.repurchase!.score - a.repurchase!.score);
  if (due.length > 0) {
    out.push({
      id: "repurchase",
      kind: "repurchase",
      severity: "positive",
      title: `${due.length} cliente${due.length === 1 ? "" : "s"} podría${due.length === 1 ? "" : "n"} volver a comprar pronto`,
      summary: "Según su frecuencia habitual de compra, están cerca de su próxima compra esperada.",
      evidence: due.slice(0, 5).map((c) => ({ label: c.name, value: c.repurchase!.reason })),
      recommendation: "Es un buen momento para enviarles un recordatorio o una promoción.",
      href: "/customers?segment=recompra",
    });
  }

  // 5) Revenue trend (last 3 complete months)
  const series = monthlySeries(ds.transactions, ds.sales, lastComplete, 6);
  const recent = series.slice(-3).map((p) => p.income);
  const prior = series.slice(0, 3).map((p) => p.income);
  const sumRecent = recent.reduce((a, b) => a + b, 0);
  const sumPrior = prior.reduce((a, b) => a + b, 0);
  const trend = pctChange(sumRecent, sumPrior);
  if (sumPrior > 0 && trend !== null && Math.abs(trend) >= 0.1) {
    const up = trend > 0;
    out.push({
      id: "revenue_trend",
      kind: "revenue_trend",
      severity: up ? "positive" : "high",
      title: up ? `Facturación en crecimiento (${formatPercent(trend, 0)})` : `Facturación en baja (${formatPercent(trend, 0)})`,
      summary: `Los ingresos de los últimos 3 meses completos suman ${money(sumRecent)} frente a ${money(sumPrior)} del trimestre anterior.`,
      evidence: series.map((p) => ({ label: p.month, value: money(p.income) })),
      recommendation: up
        ? "Identificá qué productos y clientes impulsan el crecimiento para reforzarlos."
        : "Analizá qué productos o clientes explican la caída y activá acciones comerciales.",
      href: "/predictions",
    });
  }

  // 6) Stock alerts with recent demand
  const alerts = stockAlerts(ds.products);
  if (alerts.length > 0) {
    const sellingIds = new Set(perfNow.map((p) => p.productId));
    const critical = alerts.filter((a) => sellingIds.has(a.productId));
    out.push({
      id: "low_stock",
      kind: "low_stock",
      severity: critical.length > 0 ? "high" : "medium",
      title: `${alerts.length} producto${alerts.length === 1 ? "" : "s"} con stock bajo o agotado`,
      summary:
        critical.length > 0
          ? `${critical.length} de ellos se vendieron en los últimos 30 días: riesgo de perder ventas.`
          : "Están en o por debajo del stock mínimo configurado.",
      evidence: alerts.slice(0, 6).map((a) => ({
        label: a.name,
        value: `${formatNumber(a.stock)} en stock (mínimo ${formatNumber(a.minStock)})`,
      })),
      recommendation: "Registrá una compra para reponer los productos con demanda activa.",
      href: "/inventory?filter=low",
    });
  }

  // 7) Dead stock
  const dead = deadStock(ds.products, ds.saleItems, ds.sales, today, 90);
  const immobilized = dead.reduce((a, d) => a + d.immobilized, 0);
  if (dead.length > 0 && immobilized > 0 && ds.sales.length > 0) {
    out.push({
      id: "dead_stock",
      kind: "dead_stock",
      severity: "low",
      title: `${money(immobilized)} inmovilizados en productos sin ventas`,
      summary: `${dead.length} producto${dead.length === 1 ? "" : "s"} con stock no registra${dead.length === 1 ? "" : "n"} ventas en 90 días.`,
      evidence: dead.slice(0, 5).map((d) => ({ label: d.name, value: `${formatNumber(d.stock)} u. · ${money(d.immobilized)} al costo` })),
      recommendation: "Considerá promociones, combos o liquidar para recuperar capital de trabajo.",
      href: "/inventory",
    });
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}
