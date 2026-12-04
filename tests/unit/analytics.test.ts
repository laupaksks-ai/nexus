import { describe, expect, it } from "vitest";
import { addMonths, daysBetween, monthsBetween, resolvePeriod } from "@/lib/analytics/dates";
import { categoryBreakdown, monthlySeries, pctChange, summarizePeriod } from "@/lib/analytics/kpis";
import { deadStock, productPerformance, stockAlerts } from "@/lib/analytics/products";
import { classify, customerInsights, repurchaseSignal } from "@/lib/analytics/customers";
import { forecastSeries, linearFit, liquidityProjection } from "@/lib/analytics/forecast";
import { detectOpportunities } from "@/lib/analytics/opportunities";
import type { BusinessDataset, ProductRow, SaleItemRow, SaleRow, TxRow } from "@/lib/analytics/types";

describe("dates", () => {
  it("adds months across years", () => {
    expect(addMonths("2026-11", 3)).toBe("2027-02");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(monthsBetween("2026-10", "2027-01")).toEqual(["2026-10", "2026-11", "2026-12", "2027-01"]);
    expect(daysBetween("2026-02-27", "2026-03-01")).toBe(2);
  });

  it("resolves month-to-date against the same days of last month", () => {
    const { current, previous } = resolvePeriod("this_month", "2026-03-31");
    expect(current).toEqual({ from: "2026-03-01", to: "2026-03-31" });
    expect(previous).toEqual({ from: "2026-02-01", to: "2026-02-28" }); // clamps to month end
    const p30 = resolvePeriod("last_30", "2026-12-04");
    expect(p30.current.from).toBe("2026-11-05");
    expect(p30.previous.to).toBe("2026-11-04");
  });
});

const tx = (type: "income" | "expense", amount: number, occurred_on: string, category_id: string | null = null): TxRow => ({
  type,
  amount,
  occurred_on,
  category_id,
});

describe("kpis", () => {
  const txs = [tx("income", 1000, "2026-05-02"), tx("income", 500, "2026-05-20"), tx("expense", 400, "2026-05-10"), tx("income", 999, "2026-04-30")];
  const sales: SaleRow[] = [
    { id: "s1", customer_id: "c1", sale_date: "2026-05-02", status: "completed", total: 1000, cost_total: 600 },
    { id: "s2", customer_id: "c1", sale_date: "2026-05-20", status: "completed", total: 500, cost_total: 200 },
    { id: "s3", customer_id: "c2", sale_date: "2026-05-21", status: "voided", total: 800, cost_total: 100 },
  ];

  it("summarizes only rows inside the range and ignores voided sales", () => {
    const s = summarizePeriod(txs, sales, { from: "2026-05-01", to: "2026-05-31" });
    expect(s.revenue).toBe(1500);
    expect(s.expenses).toBe(400);
    expect(s.net).toBe(1100);
    expect(s.salesCount).toBe(2);
    expect(s.grossProfit).toBe(700);
    expect(s.avgTicket).toBe(750);
    expect(s.activeCustomers).toBe(1);
  });

  it("returns null change for a zero base", () => {
    expect(pctChange(10, 0)).toBeNull();
    expect(pctChange(150, 100)).toBeCloseTo(0.5);
  });

  it("builds a continuous monthly series", () => {
    const series = monthlySeries(txs, sales, "2026-05", 3);
    expect(series.map((p) => p.month)).toEqual(["2026-03", "2026-04", "2026-05"]);
    expect(series[1].income).toBe(999);
    expect(series[2]).toMatchObject({ income: 1500, expenses: 400, net: 1100, sales: 2 });
  });

  it("breaks down by category with shares", () => {
    const rows = categoryBreakdown(
      [tx("expense", 300, "2026-05-01", "rent"), tx("expense", 100, "2026-05-02", null)],
      [{ id: "rent", name: "Alquiler", kind: "expense" }],
      "expense",
      { from: "2026-05-01", to: "2026-05-31" },
    );
    expect(rows[0]).toMatchObject({ name: "Alquiler", total: 300, share: 0.75 });
    expect(rows[1].name).toBe("Sin categoría");
  });
});

const product = (id: string, over: Partial<ProductRow> = {}): ProductRow => ({
  id,
  name: id.toUpperCase(),
  unit_cost: 50,
  sale_price: 100,
  stock: 10,
  min_stock: 2,
  active: true,
  ...over,
});

describe("products", () => {
  const sales: SaleRow[] = [{ id: "s1", customer_id: null, sale_date: "2026-05-10", status: "completed", total: 0, cost_total: 0 }];
  const items: SaleItemRow[] = [
    { sale_id: "s1", product_id: "a", description: "A", quantity: 3, unit_price: 100, unit_cost: 50 },
    { sale_id: "s1", product_id: "b", description: "B", quantity: 1, unit_price: 40, unit_cost: 60 },
  ];

  it("computes revenue, cost and margin per product", () => {
    const perf = productPerformance(items, sales, [product("a"), product("b")], { from: "2026-05-01", to: "2026-05-31" }, 30);
    expect(perf[0]).toMatchObject({ productId: "a", units: 3, revenue: 300, cost: 150, grossProfit: 150, marginPct: 0.5 });
    expect(perf[1].marginPct).toBeCloseTo(-0.5);
    expect(perf[0].daysOfStock).toBeCloseTo(100);
  });

  it("flags low and out-of-stock products", () => {
    const alerts = stockAlerts([product("a", { stock: 0 }), product("b", { stock: 2 }), product("c", { stock: 5 })]);
    expect(alerts.map((a) => [a.productId, a.severity])).toEqual([
      ["a", "out"],
      ["b", "low"],
    ]);
  });

  it("detects dead stock and immobilized capital", () => {
    const dead = deadStock([product("a"), product("z", { stock: 4, unit_cost: 25 })], items, sales, "2026-05-31", 90);
    expect(dead).toEqual([{ productId: "z", name: "Z", stock: 4, immobilized: 100 }]);
  });
});

describe("customers", () => {
  it("classifies segments by recency and rhythm", () => {
    expect(classify(0, 0, null)).toBe("sin_compras");
    expect(classify(1, 10, null)).toBe("nuevo");
    expect(classify(5, 20, 15)).toBe("frecuente");
    expect(classify(4, 40, 15)).toBe("en_riesgo");
    expect(classify(2, 200, 20)).toBe("inactivo");
    expect(classify(1, 60, null)).toBe("ocasional");
  });

  it("signals repurchase only near the expected moment", () => {
    expect(repurchaseSignal(4, 30, 30, "2026-05-01")?.score).toBeGreaterThan(70);
    expect(repurchaseSignal(4, 5, 30, "2026-05-01")).toBeNull();
    expect(repurchaseSignal(1, 30, null, "2026-05-01")).toBeNull();
  });

  it("aggregates history per customer", () => {
    const sales: SaleRow[] = [
      { id: "1", customer_id: "c", sale_date: "2026-01-01", status: "completed", total: 100, cost_total: 0 },
      { id: "2", customer_id: "c", sale_date: "2026-01-31", status: "completed", total: 300, cost_total: 0 },
      { id: "3", customer_id: "c", sale_date: "2026-03-02", status: "completed", total: 200, cost_total: 0 },
    ];
    const [c] = customerInsights([{ id: "c", name: "Ana", created_at: "2025-12-01" }], sales, "2026-04-01");
    expect(c).toMatchObject({ orders: 3, totalSpent: 600, avgTicket: 200, lastPurchase: "2026-03-02", daysSinceLast: 30, avgIntervalDays: 30 });
    expect(c.segment).toBe("frecuente");
    expect(c.repurchase).not.toBeNull();
  });
});

describe("forecast", () => {
  it("fits a perfect line", () => {
    const fit = linearFit([10, 20, 30, 40]);
    expect(fit.b).toBeCloseTo(10);
    expect(fit.r2).toBeCloseTo(1);
  });

  it("refuses to forecast with insufficient history", () => {
    const r = forecastSeries([
      { month: "2026-01", value: 0 },
      { month: "2026-02", value: 100 },
      { month: "2026-03", value: 120 },
    ]);
    expect(r.ok).toBe(false);
  });

  it("projects a linear trend with intervals that contain the center", () => {
    const history = Array.from({ length: 8 }, (_, i) => ({ month: addMonths("2026-01", i), value: 1000 + i * 100 + (i % 2 ? 30 : -30) }));
    const r = forecastSeries(history, 3);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.points.map((p) => p.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(r.points[0].value).toBeGreaterThan(1700);
    expect(r.points[0].value).toBeLessThan(1900);
    for (const p of r.points) {
      expect(p.low).toBeLessThanOrEqual(p.value);
      expect(p.high).toBeGreaterThanOrEqual(p.value);
    }
    expect(r.limitations.length).toBeGreaterThan(0);
  });

  it("applies seasonality with 24+ months", () => {
    const history = Array.from({ length: 24 }, (_, i) => {
      const month = addMonths("2025-01", i);
      return { month, value: month.endsWith("-12") ? 3000 : 1000 };
    });
    const r = forecastSeries(history, 12);
    expect(r.ok && r.method).toBe("seasonal_trend");
    if (!r.ok) return;
    const dec = r.points.find((p) => p.month.endsWith("-12"))!;
    const jun = r.points.find((p) => p.month.endsWith("-06"))!;
    expect(dec.value).toBeGreaterThan(jun.value * 2);
  });

  it("flags liquidity risk when projected expenses exceed income", () => {
    const mk = (v: number) => Array.from({ length: 6 }, (_, i) => ({ month: addMonths("2026-01", i), value: v }));
    const income = forecastSeries(mk(1000));
    const expenses = forecastSeries(mk(1500));
    if (!income.ok || !expenses.ok) throw new Error("expected forecasts");
    const liq = liquidityProjection(income, expenses, 1200);
    expect(liq.risk).toBe("high");
    expect(liq.months[0].balance).toBe(700);
    expect(liq.months[2].balance).toBe(-300);
  });
});

describe("opportunities", () => {
  const today = "2026-06-15";
  const ds: BusinessDataset = {
    today,
    currency: "ARS",
    categories: [{ id: "mkt", name: "Marketing", kind: "expense" }],
    customers: [
      { id: "loyal", name: "Cliente Fiel", created_at: "2025-01-01" },
      { id: "lost", name: "Cliente Perdido", created_at: "2025-01-01" },
    ],
    products: [product("hot", { stock: 3, min_stock: 5 }), product("thin", { unit_cost: 95, sale_price: 100 }), product("idle", { stock: 20 })],
    transactions: [
      ...["2026-02-10", "2026-03-10", "2026-04-10"].map((d) => tx("expense", 100, d, "mkt")),
      tx("expense", 400, "2026-05-10", "mkt"),
    ],
    sales: [],
    saleItems: [],
  };
  // rising demand: 2 units 31-59 days ago, 8 units in last 30 days
  const addSale = (id: string, date: string, customer: string | null, items: [string, number, number, number][]) => {
    ds.sales.push({ id, customer_id: customer, sale_date: date, status: "completed", total: 0, cost_total: 0 });
    for (const [pid, q, price, cost] of items) {
      ds.saleItems.push({ sale_id: id, product_id: pid, description: pid, quantity: q, unit_price: price, unit_cost: cost });
    }
  };
  addSale("p1", "2026-05-01", "lost", [["hot", 2, 100, 50]]);
  addSale("n1", "2026-06-01", "loyal", [["hot", 8, 100, 50], ["thin", 10, 100, 95]]);
  addSale("l1", "2025-10-01", "lost", [["thin", 1, 100, 95]]);
  addSale("l2", "2025-11-01", "lost", [["thin", 1, 100, 95]]);
  ds.sales.find((s) => s.id === "p1")!.customer_id = null;

  it("detects demand, margin, expense, stock and dead-stock opportunities with evidence", () => {
    const ops = detectOpportunities(ds);
    const kinds = ops.map((o) => o.kind);
    expect(kinds).toContain("high_demand");
    expect(kinds).toContain("low_margin");
    expect(kinds).toContain("expense_increase");
    expect(kinds).toContain("low_stock");
    expect(kinds).toContain("dead_stock");
    expect(kinds).toContain("inactive_customers");
    for (const o of ops) expect(o.evidence.length).toBeGreaterThan(0);
    // ordered by severity: high first
    expect(ops[0].severity).toBe("high");
  });

  it("returns nothing for an empty business", () => {
    expect(detectOpportunities({ ...ds, transactions: [], sales: [], saleItems: [], products: [], customers: [] })).toEqual([]);
  });
});
