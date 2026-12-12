import { describe, expect, it } from "vitest";
import { containsPharmacology, maxUrgency, PHARMA_NOTICE, scrubDeep, scrubText, urgencyFloor } from "@/lib/ai-guard";
import { CHECKLIST_KEYS, checklistScore } from "@/lib/biosecurity";
import { detectRedFlags } from "@/lib/clinical";

describe("signos de alarma", () => {
  it("detecta dificultad respiratoria, animal caído e intoxicación", () => {
    const keys = detectRedFlags("La vaca no se levanta y tiene dificultad para respirar. Creemos que comió veneno.", [], null).map((f) => f.key);
    expect(keys).toEqual(expect.arrayContaining(["breathing", "down", "poison"]));
  });
  it("marca riesgo zoonótico en mordeduras a personas", () => {
    const flags = detectRedFlags("El perro mordió a una persona y está agresivo", [], null);
    expect(flags.some((f) => f.zoonotic)).toBe(true);
  });
  it("temperatura extrema", () => {
    expect(detectRedFlags("", [], 41.5).map((f) => f.key)).toContain("temperature");
    expect(detectRedFlags("", [], 38.5)).toHaveLength(0);
  });
  it("texto rutinario no genera alarmas", () => {
    expect(detectRedFlags("Control de rutina, buen estado general, come bien.", ["cojera"], 38.6)).toHaveLength(0);
  });
});

describe("filtro farmacológico de la IA", () => {
  it("detecta dosis y principios activos", () => {
    expect(containsPharmacology("Aplicar 5 mg/kg cada 12 horas")).toBe(true);
    expect(containsPharmacology("Podría usarse ivermectina")).toBe(true);
    expect(containsPharmacology("Aislar al animal y consultar al veterinario")).toBe(false);
  });
  it("reemplaza solo las oraciones con indicaciones farmacológicas", () => {
    const r = scrubText("Aislá al animal. Dale 2 ml de penicilina. Ofrecé agua limpia.");
    expect(r.removed).toBe(true);
    expect(r.text).toContain("Aislá al animal.");
    expect(r.text).toContain("Ofrecé agua limpia.");
    expect(r.text).not.toMatch(/penicilina/);
    expect(r.text).toContain(PHARMA_NOTICE);
  });
  it("recorre objetos anidados", () => {
    const { value, removed } = scrubDeep({ a: ["Usar meloxicam 0,5 mg/kg"], b: { c: "Limpiar el corral." } });
    expect(removed).toBe(1);
    expect(value.a[0]).toBe(PHARMA_NOTICE);
    expect(value.b.c).toBe("Limpiar el corral.");
  });
  it("la urgencia nunca baja de lo que indican los signos de alarma", () => {
    const flags = detectRedFlags("convulsiones", [], null);
    expect(urgencyFloor(flags)).toBe("emergency");
    expect(maxUrgency("routine", urgencyFloor(flags))).toBe("emergency");
    expect(maxUrgency("urgent", "routine")).toBe("urgent");
  });
});

describe("bioseguridad", () => {
  it("calcula el puntaje solo sobre ítems aplicables", () => {
    const [a, b, c, d] = CHECKLIST_KEYS;
    const s = checklistScore({ [a]: "ok", [b]: "fail", [c]: "na", [d]: "ok", desconocida: "ok" });
    expect(s).toMatchObject({ ok: 2, fail: 1, applicable: 3 });
    expect(s.pct).toBe(67);
  });
});
