import { describe, expect, it } from "vitest";
import { formatPhone, normalizePhone } from "@/lib/phone";
import { slugify } from "@/lib/slug";
import { signUpSchema, slugSchema, tenantCreateSchema } from "@/lib/validation/schemas";

describe("teléfonos", () => {
  it.each([
    ["+54 9 11 2345-6789", "+5491123456789"],
    ["54 9 11 2345 6789", "+5491123456789"],
    ["011 2345-6789", "+5491123456789"],
    ["11 2345 6789", "+5491123456789"],
    ["(351) 456-7890", "+5493514567890"],
    ["+54 11 2345 6789", "+5491123456789"],
    ["+598 99 123 456", "+59899123456"],
    ["0054 9 11 2345 6789", "+5491123456789"],
  ])("%s → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(["", "abc", "12345", "11 15 2345 6789x", "+0 123"])("rechaza %j", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it("formatea para mostrar", () => {
    expect(formatPhone("+5491123456789")).toBe("+54 9 11 2345-6789");
    expect(formatPhone(null)).toBe("");
  });
});

describe("slugs", () => {
  it("genera slugs limpios", () => {
    expect(slugify("Barbería Don Pepe!")).toBe("barberia-don-pepe");
    expect(slugify("  --El   Corte  Fino--  ")).toBe("el-corte-fino");
    expect(slugify("Ñandú & Co.")).toBe("nandu-co");
  });

  it("valida y reserva rutas del sistema", () => {
    expect(slugSchema.safeParse("barberia-don-pepe").success).toBe(true);
    expect(slugSchema.safeParse("ab").success).toBe(false);
    expect(slugSchema.safeParse("-malo").success).toBe(false);
    expect(slugSchema.safeParse("dashboard").success).toBe(false);
    expect(slugSchema.safeParse("demo-1234").success).toBe(false);
    expect(slugSchema.parse("Mi-Barberia")).toBe("mi-barberia");
  });
});

describe("formularios", () => {
  it("alta de barbería normaliza el teléfono y el checkbox", () => {
    const r = tenantCreateSchema.parse({ name: " Barbería X ", slug: "barberia-x", phone: "11 2345 6789", timezone: "America/Argentina/Buenos_Aires", ownerIsBarber: "on" });
    expect(r).toMatchObject({ name: "Barbería X", phone: "+5491123456789", ownerIsBarber: true });
    expect(r.address).toBeUndefined();
  });

  it("rechaza zonas horarias fuera de la lista", () => {
    expect(tenantCreateSchema.safeParse({ name: "Barbería X", slug: "barberia-x", timezone: "Europe/Madrid" }).success).toBe(false);
  });

  it("el registro exige aceptar términos y una contraseña robusta", () => {
    const base = { fullName: "Ana", email: "ANA@Correo.com", password: "secreto123" };
    expect(signUpSchema.safeParse(base).success).toBe(false);
    const ok = signUpSchema.parse({ ...base, acceptTerms: "on" });
    expect(ok.email).toBe("ana@correo.com");
    expect(signUpSchema.safeParse({ ...base, password: "solotexto", acceptTerms: "on" }).success).toBe(false);
  });
});
