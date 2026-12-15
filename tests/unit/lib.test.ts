import { describe, expect, it } from "vitest";
import { normalizePhone, toWhatsAppNumber } from "@/lib/phone";
import { money, tenantUpdateSchema, inviteSchema, roleChangeSchema } from "@/lib/validation/schemas";
import { can, isRole, PERMISSIONS, ROLES, ROLE_RANK } from "@/lib/auth/permissions";
import { safeNext } from "@/lib/safe-redirect";
import { csvCell } from "@/lib/csv";
import { formatMoney } from "@/lib/format";
import { dbErrorMessage } from "@/lib/errors";

describe("normalizePhone (espejo de public.normalize_phone)", () => {
  it.each([
    ["+54 9 351 555-1234", "3515551234"],
    ["0351 15 555-1234", "3515551234"],
    ["351 15 5551234", "3515551234"],
    ["0054 9 11 4444-5555", "1144445555"],
    ["011 15 4444-5555", "1144445555"],
    ["02954 15 40-1234", "2954401234"],
    ["3515551234", "3515551234"],
  ])("%s → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it("vacío o sin dígitos → null", () => {
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone(null)).toBeNull();
    expect(normalizePhone("sin número")).toBeNull();
  });

  it("WhatsApp solo con 10 dígitos válidos", () => {
    expect(toWhatsAppNumber("0351 15 555-1234")).toBe("5493515551234");
    expect(toWhatsAppNumber("4555")).toBeNull();
  });
});

describe("money()", () => {
  const req = money({ optional: false });
  const opt = money();
  it.each([
    ["12.500,50", 12500.5],
    ["12500.50", 12500.5],
    ["12.500", 12500],
    ["1.234.567", 1234567],
    ["$ 3.000", 3000],
    ["12.5", 12.5],
    [1999.999, 2000],
  ] as const)("%s → %s", (input, expected) => {
    expect(req.parse(input)).toBe(expected);
  });

  it("rechaza negativos, texto y vacío obligatorio", () => {
    expect(req.safeParse("-5").success).toBe(false);
    expect(req.safeParse("abc").success).toBe(false);
    expect(req.safeParse("").success).toBe(false);
    expect(opt.parse("")).toBeNull();
  });
});

describe("permisos", () => {
  it("cada permiso incluye al propietario y solo roles válidos", () => {
    for (const [perm, roles] of Object.entries(PERMISSIONS)) {
      expect(roles, perm).toContain("owner");
      for (const r of roles) expect(isRole(r), `${perm}:${r}`).toBe(true);
    }
  });

  it("matriz básica", () => {
    expect(can("technician", "billing:manage")).toBe(false);
    expect(can("owner", "billing:manage")).toBe(true);
    expect(can(null, "settings:read" as never)).toBe(false);
    expect(ROLE_RANK.owner).toBeGreaterThan(ROLE_RANK.admin);
    expect(ROLES).toHaveLength(5);
  });

  it("no se puede invitar como propietario", () => {
    expect(inviteSchema.safeParse({ email: "a@b.com", role: "owner" }).success).toBe(false);
    expect(inviteSchema.safeParse({ email: "A@B.com ", role: "technician" }).data?.email).toBe("a@b.com");
    expect(roleChangeSchema.safeParse({ userId: crypto.randomUUID(), role: "owner" }).success).toBe(true);
  });
});

describe("tenantUpdateSchema", () => {
  it("CUIT de 11 dígitos", () => {
    const base = { name: "Taller", timezone: "America/Argentina/Cordoba", order_prefix: "OT" };
    expect(tenantUpdateSchema.safeParse({ ...base, tax_id: "20-12345678-9" }).success).toBe(true);
    expect(tenantUpdateSchema.safeParse({ ...base, tax_id: "123" }).success).toBe(false);
  });
});

describe("safeNext (open redirect)", () => {
  it.each([
    ["/settings", "/settings"],
    ["//evil.com", "/dashboard"],
    ["/\\evil.com", "/dashboard"],
    ["https://evil.com", "/dashboard"],
    [null, "/dashboard"],
  ])("%s → %s", (input, expected) => expect(safeNext(input)).toBe(expected));
});

describe("csv y formato", () => {
  it("neutraliza inyección de fórmulas", () => {
    expect(csvCell("=HYPERLINK()")).not.toMatch(/^"?=/);
    expect(csvCell('a"b')).toBe('"a""b"');
  });
  it("formatea pesos", () => {
    expect(formatMoney(12500.5)).toMatch(/12\.500,5/);
  });
});

describe("mensajes de error de la base", () => {
  it("traduce claves conocidas y oculta detalles internos", () => {
    const known = dbErrorMessage({ message: "delivery_requires_payment" });
    expect(known).not.toContain("delivery_requires_payment");
    expect(known.length).toBeGreaterThan(10);
    const unknown = dbErrorMessage({ message: "relation secret_table does not exist" });
    expect(unknown).not.toContain("secret_table");
  });
});
