import { describe, expect, it } from "vitest";
import { isoToZonedDate, zonedDateToIso } from "@/lib/dates";
import { deviceSchema, maskImei } from "@/modules/customers/schema";
import { transitionAllowed } from "@/modules/repairs/status";

describe("fechas en la zona del negocio", () => {
  it("convierte la fecha prometida a la hora local de Córdoba (UTC-3)", () => {
    expect(zonedDateToIso("2026-12-20", "America/Argentina/Cordoba")).toBe("2026-12-20T21:00:00.000Z");
    expect(isoToZonedDate("2026-12-20T21:00:00.000Z", "America/Argentina/Cordoba")).toBe("2026-12-20");
  });
  it("un instante de madrugada UTC sigue siendo el día anterior en Argentina", () => {
    expect(isoToZonedDate("2026-12-21T02:30:00.000Z", "America/Argentina/Cordoba")).toBe("2026-12-20");
    expect(isoToZonedDate(null, "America/Argentina/Cordoba")).toBe("");
  });
});

describe("IMEI", () => {
  it("se muestra enmascarado", () => {
    expect(maskImei("351234567890123")).toBe("•••• 0123");
    expect(maskImei(null)).toBe("—");
  });
  it("acepta separadores y rechaza longitudes inválidas", () => {
    expect(deviceSchema.safeParse({ brand: "Samsung", model: "A52", imei: "35-123456-789012-3" }).success).toBe(true);
    expect(deviceSchema.safeParse({ brand: "Samsung", model: "A52", imei: "12345" }).success).toBe(false);
  });
});

describe("estados de reparación", () => {
  it("no permite entregar sin pasar por 'listo' ni reabrir órdenes cerradas", () => {
    expect(transitionAllowed("repairing", "delivered")).toBe(false);
    expect(transitionAllowed("ready", "delivered")).toBe(true);
    expect(transitionAllowed("delivered", "repairing")).toBe(false);
    expect(transitionAllowed("canceled", "received")).toBe(false);
  });
});
