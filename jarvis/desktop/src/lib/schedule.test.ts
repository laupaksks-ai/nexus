import { describe, expect, it } from "vitest";
import type { Schedule } from "./api";
import { draftToSchedule, emptyDraft, scheduleToDraft } from "./schedule";

describe("horarios de rutinas", () => {
  it("convierte el formulario en horario", () => {
    expect(draftToSchedule({ ...emptyDraft(), days: [4, 0, 2] })).toEqual({ type: "daily", time: "08:00", days: [0, 2, 4] });
    expect(draftToSchedule({ ...emptyDraft(), type: "interval", every: 2, unit: "hours" })).toEqual({
      type: "interval",
      minutes: 120,
    });
    expect(draftToSchedule({ ...emptyDraft(), type: "once", at: "2026-12-20T09:00" })).toEqual({
      type: "once",
      at: "2026-12-20T09:00",
    });
  });

  it("valida antes de enviar", () => {
    expect(draftToSchedule({ ...emptyDraft(), days: [] })).toBe("Elige al menos un día");
    expect(draftToSchedule({ ...emptyDraft(), type: "interval", every: 10, unit: "minutes" })).toMatch(/15 minutos/);
    expect(draftToSchedule({ ...emptyDraft(), type: "monthly", day: 31 })).toMatch(/1 y 28/);
    expect(draftToSchedule({ ...emptyDraft(), type: "once" })).toBe("Indica fecha y hora");
  });

  it("ida y vuelta", () => {
    for (const s of [
      { type: "daily", time: "07:30", days: [0, 1, 2, 3, 4] },
      { type: "monthly", day: 5, time: "10:00" },
      { type: "interval", minutes: 45 },
      { type: "interval", minutes: 180 },
      { type: "once", at: "2027-01-02T03:04" },
    ] satisfies Schedule[]) {
      expect(draftToSchedule(scheduleToDraft(s))).toEqual(s);
    }
  });
});
