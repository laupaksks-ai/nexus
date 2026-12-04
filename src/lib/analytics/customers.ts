import { addDays, daysBetween } from "./dates";
import type { CustomerRow, SaleRow } from "./types";

export type CustomerSegment = "frecuente" | "nuevo" | "ocasional" | "en_riesgo" | "inactivo" | "sin_compras";

export const SEGMENT_LABELS: Record<CustomerSegment, string> = {
  frecuente: "Frecuente",
  nuevo: "Nuevo",
  ocasional: "Ocasional",
  en_riesgo: "En riesgo",
  inactivo: "Inactivo",
  sin_compras: "Sin compras",
};

export const SEGMENT_DESCRIPTIONS: Record<CustomerSegment, string> = {
  frecuente: "3 o más compras y sigue comprando a su ritmo habitual.",
  nuevo: "Primera compra en los últimos 30 días.",
  ocasional: "Compra de forma esporádica.",
  en_riesgo: "Superó en más de 50% su intervalo habitual entre compras.",
  inactivo: "Sin compras hace más de 90 días (o 3 veces su intervalo habitual).",
  sin_compras: "Registrado pero todavía no compró.",
};

export interface CustomerInsight {
  customerId: string;
  name: string;
  orders: number;
  totalSpent: number;
  avgTicket: number | null;
  firstPurchase: string | null;
  lastPurchase: string | null;
  daysSinceLast: number | null;
  avgIntervalDays: number | null;
  segment: CustomerSegment;
  /** Likelihood (0-100) that the customer buys again soon, with its basis. */
  repurchase: { score: number; expectedDate: string; reason: string } | null;
}

export function customerInsights(customers: CustomerRow[], sales: SaleRow[], today: string): CustomerInsight[] {
  const byCustomer = new Map<string, SaleRow[]>();
  for (const s of sales) {
    if (s.status !== "completed" || !s.customer_id) continue;
    const list = byCustomer.get(s.customer_id) ?? [];
    list.push(s);
    byCustomer.set(s.customer_id, list);
  }

  return customers.map((c) => {
    const list = (byCustomer.get(c.id) ?? []).sort((a, b) => a.sale_date.localeCompare(b.sale_date));
    const orders = list.length;
    const totalSpent = Math.round(list.reduce((a, s) => a + s.total, 0) * 100) / 100;
    if (orders === 0) {
      return {
        customerId: c.id,
        name: c.name,
        orders,
        totalSpent,
        avgTicket: null,
        firstPurchase: null,
        lastPurchase: null,
        daysSinceLast: null,
        avgIntervalDays: null,
        segment: "sin_compras" as const,
        repurchase: null,
      };
    }
    const first = list[0].sale_date;
    const last = list[orders - 1].sale_date;
    const daysSinceLast = daysBetween(last, today);
    // distinct purchase days avoid zero intervals for same-day orders
    const days = [...new Set(list.map((s) => s.sale_date))];
    const avgIntervalDays = days.length >= 2 ? daysBetween(days[0], days[days.length - 1]) / (days.length - 1) : null;

    const segment = classify(orders, daysSinceLast, avgIntervalDays);
    const repurchase = repurchaseSignal(days.length, daysSinceLast, avgIntervalDays, last);

    return {
      customerId: c.id,
      name: c.name,
      orders,
      totalSpent,
      avgTicket: Math.round((totalSpent / orders) * 100) / 100,
      firstPurchase: first,
      lastPurchase: last,
      daysSinceLast,
      avgIntervalDays,
      segment,
      repurchase,
    };
  });
}

export function classify(orders: number, daysSinceLast: number, avgInterval: number | null): CustomerSegment {
  if (orders === 0) return "sin_compras";
  const inactiveAfter = Math.max(90, avgInterval ? avgInterval * 3 : 0);
  if (daysSinceLast > inactiveAfter) return "inactivo";
  if (avgInterval && orders >= 2 && daysSinceLast > avgInterval * 1.5 && daysSinceLast > 14) return "en_riesgo";
  if (orders >= 3) return "frecuente";
  if (orders === 1 && daysSinceLast <= 30) return "nuevo";
  return "ocasional";
}

/**
 * Repurchase signal: customers with a regular purchase rhythm whose next
 * expected purchase is near (ratio days-since-last / avg-interval in 0.7–2).
 */
export function repurchaseSignal(
  purchaseDays: number,
  daysSinceLast: number,
  avgInterval: number | null,
  lastPurchase: string,
): CustomerInsight["repurchase"] {
  if (!avgInterval || purchaseDays < 2 || avgInterval < 1) return null;
  const ratio = daysSinceLast / avgInterval;
  if (ratio < 0.7 || ratio > 2) return null;
  // closeness to the expected moment (1.0) + history depth
  const closeness = 1 - Math.min(Math.abs(ratio - 1), 1);
  const depth = Math.min(purchaseDays / 6, 1);
  const score = Math.round((0.65 * closeness + 0.35 * depth) * 100);
  return {
    score,
    expectedDate: addDays(lastPurchase, Math.round(avgInterval)),
    reason: `Compra en promedio cada ${Math.round(avgInterval)} días (${purchaseDays} compras); su última compra fue hace ${daysSinceLast} días.`,
  };
}
