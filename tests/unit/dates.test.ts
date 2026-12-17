import { describe, expect, it } from "vitest";
import { resolveRange, todayIn } from "@/lib/dates";

describe("períodos de los filtros", () => {
  const today = "2026-12-17";
  it("hoy y ayer comparan contra el día anterior", () => {
    expect(resolveRange({ period: "today" }, today)).toMatchObject({ from: today, to: today, prevFrom: "2026-12-16", prevTo: "2026-12-16" });
    expect(resolveRange({ period: "yesterday" }, today)).toMatchObject({ from: "2026-12-16", to: "2026-12-16" });
  });
  it("últimos 7 y 30 días incluyen hoy", () => {
    expect(resolveRange({ period: "7d" }, today)).toMatchObject({ from: "2026-12-11", to: today, prevFrom: "2026-12-04", prevTo: "2026-12-10" });
    expect(resolveRange({ period: "30d" }, today).from).toBe("2026-11-18");
  });
  it("mes actual se compara con los mismos días del mes anterior", () => {
    expect(resolveRange({ period: "month" }, today)).toMatchObject({ from: "2026-12-01", to: today, prevFrom: "2026-11-01", prevTo: "2026-11-17" });
    expect(resolveRange({ period: "prev_month" }, "2026-03-10")).toMatchObject({ from: "2026-02-01", to: "2026-02-28", prevFrom: "2026-01-01", prevTo: "2026-01-28" });
  });
  it("personalizado valida el rango y si no, vuelve a hoy", () => {
    expect(resolveRange({ period: "custom", from: "2026-12-01", to: "2026-12-10" }, today)).toMatchObject({ from: "2026-12-01", to: "2026-12-10" });
    expect(resolveRange({ period: "custom", from: "2026-12-10", to: "2026-12-01" }, today)).toMatchObject({ from: today, to: today });
    expect(resolveRange({ period: "inventado" }, today).key).toBe("today");
  });
  it("calcula el día en la zona horaria del comercio", () => {
    expect(todayIn("America/Argentina/Cordoba", new Date("2026-12-18T02:30:00Z"))).toBe("2026-12-17");
  });
});
