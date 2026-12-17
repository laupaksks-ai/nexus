import { describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";
import { visibleNav } from "@/components/layout/nav-items";

describe("permisos", () => {
  it("el administrador puede todo, incluso administrar usuarios", () => {
    const admin = { role: "admin" as const, permissions: new Set<string>() };
    expect(can(admin, "sales:cancel")).toBe(true);
    expect(can(admin, "members:manage")).toBe(true);
  });
  it("el encargado solo tiene los permisos configurados", () => {
    const encargado = { role: "manager" as const, permissions: new Set(["pos:sell", "products:view"]) };
    expect(can(encargado, "pos:sell")).toBe(true);
    expect(can(encargado, "sales:cancel")).toBe(false);
    expect(can(encargado, "members:manage")).toBe(false);
    expect(can(null, "pos:sell")).toBe(false);
  });
  it("el menú solo muestra secciones permitidas", () => {
    const encargado = { role: "manager" as const, permissions: new Set(["pos:sell", "products:view"]) };
    const hrefs = visibleNav(encargado).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).toContain("/pos");
    expect(hrefs).not.toContain("/dashboard");
    expect(hrefs).not.toContain("/finance");
  });
});
