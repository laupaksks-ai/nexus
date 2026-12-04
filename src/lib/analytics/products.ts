import { addDays, inRange, type DateRange } from "./dates";
import type { ProductRow, SaleItemRow, SaleRow } from "./types";

export interface ProductPerformance {
  productId: string;
  name: string;
  units: number;
  revenue: number;
  cost: number;
  grossProfit: number;
  marginPct: number | null; // grossProfit / revenue
  listMarginPct: number | null; // (sale_price - unit_cost) / sale_price, from catalog
  stock: number | null;
  minStock: number | null;
  avgDailyUnits: number; // over the analysed range
  daysOfStock: number | null; // stock / avgDailyUnits
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function listMargin(p: Pick<ProductRow, "sale_price" | "unit_cost">): number | null {
  if (p.sale_price <= 0) return null;
  return (p.sale_price - p.unit_cost) / p.sale_price;
}

export function productPerformance(
  items: SaleItemRow[],
  sales: SaleRow[],
  products: ProductRow[],
  range: DateRange,
  rangeDays: number,
): ProductPerformance[] {
  const valid = new Set(sales.filter((s) => s.status === "completed" && inRange(s.sale_date, range)).map((s) => s.id));
  const byProduct = new Map<string, { name: string; units: number; revenue: number; cost: number }>();
  for (const it of items) {
    if (!it.product_id || !valid.has(it.sale_id)) continue;
    const row = byProduct.get(it.product_id) ?? { name: it.description, units: 0, revenue: 0, cost: 0 };
    row.units += it.quantity;
    row.revenue += it.quantity * it.unit_price;
    row.cost += it.quantity * it.unit_cost;
    byProduct.set(it.product_id, row);
  }
  const catalog = new Map(products.map((p) => [p.id, p]));
  return [...byProduct.entries()]
    .map(([productId, r]) => {
      const p = catalog.get(productId);
      const avgDailyUnits = rangeDays > 0 ? r.units / rangeDays : 0;
      return {
        productId,
        name: p?.name ?? r.name,
        units: r.units,
        revenue: round2(r.revenue),
        cost: round2(r.cost),
        grossProfit: round2(r.revenue - r.cost),
        marginPct: r.revenue > 0 ? (r.revenue - r.cost) / r.revenue : null,
        listMarginPct: p ? listMargin(p) : null,
        stock: p?.stock ?? null,
        minStock: p?.min_stock ?? null,
        avgDailyUnits,
        daysOfStock: p && avgDailyUnits > 0 ? p.stock / avgDailyUnits : null,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

export interface StockAlert {
  productId: string;
  name: string;
  stock: number;
  minStock: number;
  severity: "out" | "low";
}

export function stockAlerts(products: ProductRow[]): StockAlert[] {
  return products
    .filter((p) => p.active && (p.stock <= 0 || (p.min_stock > 0 && p.stock <= p.min_stock)))
    .map((p) => ({
      productId: p.id,
      name: p.name,
      stock: p.stock,
      minStock: p.min_stock,
      severity: (p.stock <= 0 ? "out" : "low") as "out" | "low",
    }))
    .sort((a, b) => a.stock - b.stock);
}

/** Products with stock but no completed sale in the last `days` days. */
export function deadStock(
  products: ProductRow[],
  items: SaleItemRow[],
  sales: SaleRow[],
  today: string,
  days = 90,
): { productId: string; name: string; stock: number; immobilized: number }[] {
  const range = { from: addDays(today, -(days - 1)), to: today };
  const recent = new Set(sales.filter((s) => s.status === "completed" && inRange(s.sale_date, range)).map((s) => s.id));
  const sold = new Set(items.filter((i) => i.product_id && recent.has(i.sale_id)).map((i) => i.product_id));
  return products
    .filter((p) => p.active && p.stock > 0 && !sold.has(p.id))
    .map((p) => ({ productId: p.id, name: p.name, stock: p.stock, immobilized: round2(p.stock * p.unit_cost) }))
    .sort((a, b) => b.immobilized - a.immobilized);
}
