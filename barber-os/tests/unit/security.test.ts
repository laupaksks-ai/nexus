import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/safe-redirect";
import { dbErrorMessage } from "@/lib/errors";
import { isPublicPath } from "@/lib/supabase/proxy";

describe("redirecciones seguras", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/invite/abc", "/invite/abc"],
    ["https://evil.com", "/dashboard"],
    ["//evil.com", "/dashboard"],
    ["/\\evil.com", "/dashboard"],
    [null, "/dashboard"],
  ])("%j → %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});

describe("rutas públicas", () => {
  it("solo las de acceso, legales y la portada", () => {
    expect(isPublicPath("/")).toBe(true);
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/callback")).toBe(true);
    expect(isPublicPath("/privacidad")).toBe(true);
    expect(isPublicPath("/dashboard")).toBe(false);
    expect(isPublicPath("/settings/team")).toBe(false);
    expect(isPublicPath("/loginx")).toBe(false);
    expect(isPublicPath("/invite/abc")).toBe(true);
  });
});

describe("errores de base de datos", () => {
  it("traduce los códigos propios sin filtrar detalles internos", () => {
    expect(dbErrorMessage({ message: 'conflicting key value violates exclusion constraint "appointments_no_overlap"', code: "23P01" })).toMatch(/ya tiene un turno/);
    expect(dbErrorMessage({ message: "last_owner" })).toMatch(/al menos un dueño/);
    expect(dbErrorMessage({ message: "new row violates row-level security policy for table customers", code: "42501" })).toMatch(/permisos/);
    expect(dbErrorMessage({ message: "relation secret_table does not exist", code: "42P01" })).toBe("No se pudo completar la operación. Intentá nuevamente.");
  });
});
