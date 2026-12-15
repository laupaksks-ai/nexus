import { describe, expect, it } from "vitest";
import { PERMISSIONS, ROLES, assignableRoles, can, isRole } from "@/lib/auth/permissions";

describe("matriz de permisos", () => {
  it("el dueño tiene todos los permisos", () => {
    for (const p of Object.keys(PERMISSIONS) as (keyof typeof PERMISSIONS)[]) expect(can("owner", p), p).toBe(true);
  });

  it("el encargado tiene todo salvo gestionar la suscripción", () => {
    expect(can("manager", "billing:manage")).toBe(false);
    expect(can("manager", "finance:view")).toBe(true);
    expect(can("manager", "members:manage")).toBe(true);
  });

  it("el barbero no ve finanzas, agenda ajena ni la base completa de clientes", () => {
    expect(can("barber", "finance:view")).toBe(false);
    expect(can("barber", "appointments:view_all")).toBe(false);
    expect(can("barber", "customers:view")).toBe(false);
    expect(can("barber", "customers:view_own")).toBe(true);
    expect(can("barber", "audit:view")).toBe(false);
  });

  it("recepción opera la agenda pero no configura la barbería", () => {
    expect(can("receptionist", "appointments:manage_all")).toBe(true);
    expect(can("receptionist", "tenant:update")).toBe(false);
    expect(can("receptionist", "services:manage")).toBe(false);
    expect(can("receptionist", "finance:view")).toBe(false);
  });

  it("sin rol no hay permisos", () => {
    expect(can(null, "dashboard:view")).toBe(false);
    expect(can(undefined, "dashboard:view")).toBe(false);
  });

  it("solo se asignan roles inferiores al propio (salvo el dueño)", () => {
    expect(assignableRoles("owner")).toEqual([...ROLES]);
    expect(assignableRoles("manager")).toEqual(["receptionist", "barber"]);
    expect(assignableRoles("receptionist")).toEqual([]);
    expect(assignableRoles("barber")).toEqual([]);
  });

  it("isRole valida valores externos", () => {
    expect(isRole("owner")).toBe(true);
    expect(isRole("superadmin")).toBe(false);
    expect(isRole(1)).toBe(false);
  });
});
