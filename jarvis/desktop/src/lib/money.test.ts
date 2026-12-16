import { describe, expect, it } from "vitest";
import { formatMoney } from "./money";

describe("formatMoney", () => {
  it("formatea como el núcleo", () => {
    expect(formatMoney(1250050)).toBe("$ 12.500,50");
    expect(formatMoney(1250050, "ARS")).toBe("$ 12.500,50");
    expect(formatMoney(1250050, "USD")).toBe("$ 12.500,50 USD");
    expect(formatMoney(-500, "EUR")).toBe("-5,00 EUR");
    expect(formatMoney(5)).toBe("$ 0,05");
    expect(formatMoney(123456700)).toBe("$ 1.234.567,00");
    expect(formatMoney(null)).toBe("—");
  });
});
