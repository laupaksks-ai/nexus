import { describe, expect, it } from "vitest";
import { costChange, paymentState, purchaseLineTotal, purchaseTotal } from "@/modules/purchases/totals";
import { purchaseInputSchema } from "@/lib/validation/schemas";
import { dayBounds } from "@/lib/dates";

const id = "6f1c2a1e-1b2c-4d5e-8f90-0a1b2c3d4e5f";

describe("compras", () => {
  it("calcula los totales con el mismo redondeo que la base", () => {
    expect(purchaseLineTotal({ quantity: 12, unit_cost: 1100 })).toBe(13200);
    expect(purchaseLineTotal({ quantity: 1.2345, unit_cost: 999.99 })).toBe(1234.99); // 1,235 kg × 999,99 = 1234,98765
    expect(purchaseTotal([{ quantity: 3, unit_cost: 0.1 }, { quantity: 3, unit_cost: 0.2 }])).toBe(0.9);
  });
  it("muestra la variación de costo y el estado de pago", () => {
    expect(costChange(1000, 1100)).toBe(10);
    expect(costChange(0, 500)).toBeNull();
    expect(paymentState(1000, 0)).toBe("unpaid");
    expect(paymentState(1000, 400)).toBe("partial");
    expect(paymentState(1000, 1000)).toBe("paid");
  });
  it("no acepta un pago mayor al total ni un pago sin medio", () => {
    const base = { client_uuid: id, supplier_id: id, items: [{ product_id: id, quantity: 2, unit_cost: 100 }] };
    expect(purchaseInputSchema.safeParse({ ...base, paid_amount: 300, method_id: id }).success).toBe(false);
    expect(purchaseInputSchema.safeParse({ ...base, paid_amount: 100 }).success).toBe(false);
    expect(purchaseInputSchema.safeParse({ ...base, paid_amount: 200, method_id: id }).success).toBe(true);
    expect(purchaseInputSchema.safeParse({ ...base, items: [] }).success).toBe(false);
  });
  it("convierte días locales de Argentina a límites UTC", () => {
    expect(dayBounds("2026-12-01", "2026-12-31")).toEqual({ start: "2026-12-01T00:00:00-03:00", end: "2027-01-01T00:00:00-03:00" });
  });
});
