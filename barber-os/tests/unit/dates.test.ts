import { describe, expect, it } from "vitest";
import { addDays, isDateString, previousPeriod, relativeChange, resolveRange, todayIn } from "@/lib/dates";
import { accessNotice } from "@/lib/access";

const TZ = "America/Argentina/Buenos_Aires";
// 15/12/2026 01:30 UTC = 14/12/2026 22:30 en Buenos Aires
const NOW = new Date("2026-12-15T01:30:00Z");

describe("fechas en la zona de la barbería", () => {
  it("hoy depende de la zona horaria, no del servidor", () => {
    expect(todayIn(TZ, NOW)).toBe("2026-12-14");
    expect(todayIn("UTC", NOW)).toBe("2026-12-15");
  });

  it("valida fechas reales", () => {
    expect(isDateString("2026-02-28")).toBe(true);
    expect(isDateString("2026-02-30")).toBe(false);
    expect(isDateString("2026-2-1")).toBe(false);
  });

  it("suma días cruzando meses y años", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("resuelve los atajos de período", () => {
    expect(resolveRange({ range: "today" }, TZ, NOW)).toEqual({ from: "2026-12-14", to: "2026-12-14", preset: "today" });
    expect(resolveRange({ range: "7d" }, TZ, NOW)).toEqual({ from: "2026-12-08", to: "2026-12-14", preset: "7d" });
    expect(resolveRange({ range: "month" }, TZ, NOW)).toEqual({ from: "2026-12-01", to: "2026-12-14", preset: "month" });
    expect(resolveRange({}, TZ, NOW)).toEqual({ from: "2026-11-15", to: "2026-12-14", preset: "30d" });
  });

  it("acepta rangos libres válidos y descarta inválidos", () => {
    expect(resolveRange({ from: "2026-01-01", to: "2026-01-31" }, TZ, NOW).preset).toBe("custom");
    expect(resolveRange({ from: "2026-02-01", to: "2026-01-01" }, TZ, NOW).preset).toBe("30d");
    expect(resolveRange({ from: "2020-01-01", to: "2026-01-01" }, TZ, NOW).preset).toBe("30d");
    expect(resolveRange({ from: "x", to: "y" }, TZ, NOW).preset).toBe("30d");
  });

  it("calcula el período anterior de igual duración", () => {
    expect(previousPeriod({ from: "2026-12-01", to: "2026-12-14" })).toEqual({ from: "2026-11-17", to: "2026-11-30" });
    expect(previousPeriod({ from: "2026-12-14", to: "2026-12-14" })).toEqual({ from: "2026-12-13", to: "2026-12-13" });
  });

  it("variación relativa sin dividir por cero", () => {
    expect(relativeChange(120, 100)).toBeCloseTo(0.2);
    expect(relativeChange(5, 0)).toBeNull();
    expect(relativeChange(null, 10)).toBeNull();
  });
});

describe("avisos de suscripción", () => {
  const base = { plan_code: "start", plan_name: "Start", current_period_end: null };
  it("cuenta los días de prueba", () => {
    const n = accessNotice({ ...base, status: "trial", trial_ends_at: "2026-12-25T01:30:00Z" }, NOW);
    expect(n?.tone).toBe("info");
    expect(n?.text).toContain("10 días");
  });
  it("advierte al final de la prueba y en deuda o suspensión", () => {
    expect(accessNotice({ ...base, status: "trial", trial_ends_at: "2026-12-16T01:30:00Z" }, NOW)?.tone).toBe("warning");
    expect(accessNotice({ ...base, status: "trial", trial_ends_at: "2026-12-01T00:00:00Z" }, NOW)?.tone).toBe("danger");
    expect(accessNotice({ ...base, status: "past_due", trial_ends_at: null }, NOW)?.tone).toBe("warning");
    expect(accessNotice({ ...base, status: "suspended", trial_ends_at: null }, NOW)?.text).toContain("se conservan");
    expect(accessNotice({ ...base, status: "active", trial_ends_at: null }, NOW)).toBeNull();
  });
});

describe("zonas horarias de la barbería", () => {
  it("convierte hora local a UTC (Argentina, sin horario de verano)", async () => {
    const { zonedToUtc, timeIn, dateIn, weekdayOf } = await import("@/lib/dates");
    expect(zonedToUtc("2026-12-16", "10:00", "America/Argentina/Buenos_Aires").toISOString()).toBe("2026-12-16T13:00:00.000Z");
    expect(zonedToUtc("2026-12-16", "23:30", "America/Argentina/Buenos_Aires").toISOString()).toBe("2026-12-17T02:30:00.000Z");
    expect(timeIn("2026-12-17T02:30:00.000Z", "America/Argentina/Buenos_Aires")).toBe("23:30");
    expect(dateIn("2026-12-17T02:30:00.000Z", "America/Argentina/Buenos_Aires")).toBe("2026-12-16");
    expect(weekdayOf("2026-12-16")).toBe(3);
  });

  it("respeta el horario de verano (Santiago de Chile)", async () => {
    const { zonedToUtc } = await import("@/lib/dates");
    expect(zonedToUtc("2026-12-16", "10:00", "America/Santiago").toISOString()).toBe("2026-12-16T13:00:00.000Z"); // UTC-3 en verano
    expect(zonedToUtc("2026-07-16", "10:00", "America/Santiago").toISOString()).toBe("2026-07-16T14:00:00.000Z"); // UTC-4 en invierno
    expect(zonedToUtc("2026-07-16", "10:00", "America/Mexico_City").toISOString()).toBe("2026-07-16T16:00:00.000Z");
  });
});
