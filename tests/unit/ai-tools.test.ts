import { describe, expect, it } from "vitest";
import { AI_TOOLS, toolsFor } from "@/server/ai/tools";
import type { OrgContext } from "@/lib/auth/session";

const ctxWith = (permissions: string[]) => ({ role: "manager", permissions: new Set(permissions) }) as unknown as OrgContext;

describe("herramientas de NEXUS AI", () => {
  it("cumplen el formato estricto: todas las propiedades requeridas y sin extras", () => {
    for (const t of AI_TOOLS) {
      expect(t.input_schema.additionalProperties).toBe(false);
      expect([...t.input_schema.required].sort()).toEqual(Object.keys(t.input_schema.properties).sort());
      expect(t.name).toMatch(/^[a-z_]+$/);
    }
  });

  it("se ofrecen solo las que el usuario tiene permitidas", () => {
    expect(toolsFor(ctxWith([])).map((t) => t.name)).toEqual([]);
    expect(toolsFor(ctxWith(["products:view"])).map((t) => t.name)).toEqual(["inventory_status", "search_products"]);
    expect(toolsFor(ctxWith(["finance:view"])).map((t) => t.name)).toEqual(["supplier_debts", "finance_summary"]);
  });

  it("validan fechas antes de consultar", async () => {
    const sales = AI_TOOLS.find((t) => t.name === "sales_summary")!;
    const ctx = ctxWith(["stats:view"]);
    await expect(sales.run(ctx, { from: "2026-13-01", to: "2026-12-01" })).rejects.toThrow();
    await expect(sales.run(ctx, { from: "2026-12-10", to: "2026-12-01" })).rejects.toThrow();
    await expect(sales.run(ctx, { from: "2020-01-01", to: "2026-12-01" })).rejects.toThrow();
  });
});
