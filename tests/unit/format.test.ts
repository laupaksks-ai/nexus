import { describe, expect, it } from "vitest";
import { delta, formatDate, formatDateTime, formatMoney, formatQty, parseAmount } from "@/lib/format";

describe("formato argentino", () => {
  it("formatea pesos con punto de miles y coma decimal", () => {
    expect(formatMoney(1234.5)).toBe("$ 1.234,50");
    expect(formatMoney(1500, { compact: true })).toBe("$ 1.500");
    expect(formatMoney(-200)).toBe("−$ 200,00");
    expect(formatMoney(null)).toBe("—");
  });

  it("muestra fechas DD/MM/AAAA sin corrimientos de zona horaria", () => {
    expect(formatDate("2026-12-01")).toBe("01/12/2026");
    // 02:30 UTC del 18/12 = 23:30 del 17/12 en Córdoba (UTC−3)
    expect(formatDate("2026-12-18T02:30:00Z")).toBe("17/12/2026");
    expect(formatDateTime("2026-12-18T02:30:00Z")).toBe("17/12/2026 23:30");
  });

  it("interpreta montos escritos a la argentina", () => {
    expect(parseAmount("1.234,50")).toBe(1234.5);
    expect(parseAmount("1234,5")).toBe(1234.5);
    expect(parseAmount("1234.50")).toBe(1234.5);
    expect(parseAmount("1.500")).toBe(1500);
    expect(parseAmount("$ 2.000")).toBe(2000);
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("")).toBeNull();
  });

  it("formatea cantidades según la unidad", () => {
    expect(formatQty(3)).toBe("3 u.");
    expect(formatQty(0.25, "kg")).toBe("0,25 kg");
  });

  it("calcula variaciones solo si hay base de comparación", () => {
    expect(delta(150, 100)).toBe(50);
    expect(delta(100, 0)).toBeNull();
  });
});
