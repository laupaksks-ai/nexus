import { describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";
import { visibleNav } from "@/components/layout/nav-items";

describe("permisos", () => {
  it("el administrador puede todo, incluso administrar usuarios", () => {
    const admin = { role: "admin" as const, permissions: new Set<string>() };
    expect(can(admin, "sales:cancel")).toBe(true);
    expect(can(admin, "members:manage")).toBe(true);
  });
  it("los demás roles solo tienen los permisos configurados", () => {
    const employee = { role: "employee" as const, permissions: new Set(["pos:sell", "products:view"]) };
    expect(can(employee, "pos:sell")).toBe(true);
    expect(can(employee, "sales:cancel")).toBe(false);
    expect(can(employee, "members:manage")).toBe(false);
    expect(can(null, "pos:sell")).toBe(false);
  });
  it("el menú solo muestra secciones permitidas", () => {
    const employee = { role: "employee" as const, permissions: new Set(["pos:sell", "products:view"]) };
    const hrefs = visibleNav(employee).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).toContain("/pos");
    expect(hrefs).not.toContain("/dashboard");
    expect(hrefs).not.toContain("/finance");
  });
});
