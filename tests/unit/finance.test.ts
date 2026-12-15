import { describe, expect, it } from "vitest";
import { zonedDateTime } from "@/lib/dates";
import { searchTerm } from "@/lib/utils";
import { linesPayload, linesTotal, type Line } from "@/modules/finance/line-items";
import { periodParams, resolvePeriod } from "@/modules/finance/period";
import { bucketLabel, delta } from "@/modules/finance/report";
import { expenseSchema, purchaseSchema, saleSchema } from "@/modules/finance/schema";

const TZ = "America/Argentina/Cordoba";
// 15/12/2026 01:30 UTC = 14/12/2026 22:30 en Córdoba
const NOW = new Date("2026-12-15T01:30:00Z");

describe("períodos en la zona del negocio", () => {
  it("'este mes' usa el día local, no el UTC", () => {
    const p = resolvePeriod({}, TZ, NOW);
    expect([p.from, p.to, p.preset]).toEqual(["2026-12-01", "2026-12-14", "month"]);
    expect(p.fromIso).toBe("2026-12-01T03:00:00.000Z");
    expect(p.toIso).toBe("2026-12-15T03:00:00.000Z");
    expect(p.days).toBe(14);
    expect(p.bucket).toBe("day");
  });
  it("el período anterior tiene la misma duración y termina el día antes", () => {
    const p = resolvePeriod({ period: "7d" }, TZ, NOW);
    expect([p.from, p.to]).toEqual(["2026-12-08", "2026-12-14"]);
    expect([p.previous.from, p.previous.to]).toEqual(["2026-12-01", "2026-12-07"]);
  });
  it("mes anterior, año y rango libre", () => {
    expect(resolvePeriod({ period: "last_month" }, TZ, NOW)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    const y = resolvePeriod({ period: "year" }, TZ, NOW);
    expect([y.from, y.bucket]).toEqual(["2026-01-01", "month"]);
    const c = resolvePeriod({ from: "2026-10-01", to: "2026-12-14" }, TZ, NOW);
    expect([c.preset, c.bucket]).toEqual(["custom", "week"]);
    expect(periodParams(c)).toEqual({ from: "2026-10-01", to: "2026-12-14" });
  });
  it("valores inválidos vuelven a 'este mes'", () => {
    for (const sp of [{ period: "x" }, { from: "2026-12-10", to: "2026-12-01" }, { from: "nope", to: "2026-12-01" }]) {
      expect(resolvePeriod(sp, TZ, NOW).preset).toBe("month");
    }
  });
});

describe("reportes", () => {
  it("variación contra el período anterior", () => {
    expect(delta(150, 100)).toBe(50);
    expect(delta(50, 100)).toBe(-50);
    expect(delta(0, 0)).toBe(0);
    expect(delta(10, 0)).toBeNull();
    expect(delta(-50, -100)).toBe(50);
  });
  it("etiquetas de los ejes", () => {
    expect(bucketLabel("2026-12-01", "month")).toMatch(/dic/i);
    expect(bucketLabel("2026-12-07", "week")).toMatch(/^Sem\. 07/);
    expect(bucketLabel("2026-12-07", "day")).not.toMatch(/2026/);
  });
  it("fecha y hora local para el CSV", () => {
    expect(zonedDateTime("2026-12-15T01:30:00Z", TZ)).toBe("2026-12-14 22:30");
    expect(zonedDateTime(null, TZ)).toBe("");
  });
});

describe("formularios de finanzas", () => {
  const key = "0b1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
  const method = "1b1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";
  const product = "2b1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6";

  it("las líneas del editor se convierten en ítems con importes es-AR", () => {
    const lines: Line[] = [
      { key: "a", product_id: product, description: "Funda", quantity: "2", price: "3.500", stock: 5 },
      { key: "b", product_id: null, description: "Templado colocado", quantity: "1", price: "2000,50", stock: null },
    ];
    expect(linesTotal(lines)).toBe(9000.5);
    const items = linesPayload(lines, "sale");
    expect(items).toEqual([
      { product_id: product, description: null, quantity: 2, unit_price: 3500 },
      { product_id: null, description: "Templado colocado", quantity: 1, unit_price: 2000.5 },
    ]);
    expect(saleSchema.safeParse({ method_id: method, idempotency_key: key, items }).success).toBe(true);
  });
  it("una venta exige ítems y cada ítem sin producto exige descripción", () => {
    expect(saleSchema.safeParse({ method_id: method, idempotency_key: key, items: [] }).success).toBe(false);
    const r = saleSchema.safeParse({ method_id: method, idempotency_key: key, items: [{ product_id: null, description: "", quantity: 1, unit_price: 10 }] });
    expect(r.success).toBe(false);
  });
  it("una compra exige producto y cantidad positiva", () => {
    const base = { purchased_at: "2026-12-14" };
    expect(purchaseSchema.safeParse({ ...base, items: [{ product_id: product, quantity: 3, unit_cost: 100 }] }).success).toBe(true);
    expect(purchaseSchema.safeParse({ ...base, items: [{ product_id: product, quantity: 0, unit_cost: 100 }] }).success).toBe(false);
  });
  it("los gastos sueltos no pueden ser compras de repuestos", () => {
    const base = { description: "Repuestos", amount: "1000", method_id: method, spent_on: "2026-12-14" };
    expect(expenseSchema.safeParse({ ...base, category: "parts_purchase" }).success).toBe(false);
    expect(expenseSchema.safeParse({ ...base, category: "rent" }).success).toBe(true);
  });
  it("la búsqueda neutraliza comodines y acentos", () => {
    expect(searchTerm("  Batería 100%_A,(B) ")).toBe("bateria 100  a  b");
  });
});
