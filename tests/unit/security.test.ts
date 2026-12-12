import { describe, expect, it } from "vitest";
import { can } from "@/lib/auth/permissions";
import { csvCell, toCsv } from "@/lib/csv";
import { safeNext } from "@/lib/safe-redirect";
import { addDays, diffDays, relativeDue, todayIn, weekStart } from "@/lib/dates";
import { animalSchema, analyzeRequestSchema, healthEventSchema, inspectionSchema } from "@/lib/validation/schemas";

const SPECIES = "0b3a6f5e-1d2c-4b8a-9e7f-123456789abc";

describe("csv", () => {
  it("neutraliza fórmulas (inyección CSV)", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell("+54 11 1234")).toBe("'+54 11 1234");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
  });
  it("comillas, saltos de línea y BOM", () => {
    expect(csvCell("a;b")).toBe('"a;b"');
    expect(csvCell(null)).toBe("");
    expect(toCsv(["A", "B"], [[1, "x"]]).startsWith("﻿A;B\r\n1;x")).toBe(true);
  });
});

describe("permisos por rol", () => {
  it("respeta la matriz Administrador / Supervisor / Inspector / Consulta", () => {
    expect(can("viewer", "data:read")).toBe(true);
    expect(can("viewer", "records:create")).toBe(false);
    expect(can("viewer", "map:precise")).toBe(false);
    expect(can("viewer", "ai:use")).toBe(false);
    expect(can("inspector", "records:create")).toBe(true);
    expect(can("inspector", "records:void")).toBe(false);
    expect(can("inspector", "animals:archive")).toBe(false);
    expect(can("supervisor", "records:void")).toBe(true);
    expect(can("supervisor", "protocols:validate")).toBe(false);
    expect(can("supervisor", "members:manage")).toBe(false);
    expect(can("admin", "protocols:validate")).toBe(true);
    expect(can("admin", "alert_rules:manage")).toBe(true);
    expect(can(null, "data:read")).toBe(false);
  });
});

describe("redirecciones seguras", () => {
  it("bloquea open redirects", () => {
    expect(safeNext("/animals?x=1")).toBe("/animals?x=1");
    expect(safeNext("https://evil.com")).toBe("/dashboard");
    expect(safeNext("//evil.com")).toBe("/dashboard");
    expect(safeNext("/\\evil.com")).toBe("/dashboard");
    expect(safeNext(undefined)).toBe("/dashboard");
  });
});

describe("fechas", () => {
  it("calcula días y semanas sin corrimientos de zona horaria", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(diffDays("2026-12-11", "2026-12-01")).toBe(10);
    expect(weekStart("2026-12-13")).toBe("2026-12-07");
    expect(relativeDue("2026-12-08", "2026-12-11")).toBe("Hace 3 días");
    expect(todayIn("America/Argentina/Buenos_Aires", new Date("2026-12-11T02:00:00Z"))).toBe("2026-12-10");
    expect(todayIn("Zona/Inexistente", new Date("2026-12-11T02:00:00Z"))).toBe("2026-12-11");
  });
});

describe("validación de esquemas", () => {
  it("animal: microchip y fecha de nacimiento", () => {
    expect(animalSchema.safeParse({ species_id: SPECIES, microchip: "12 34" }).success).toBe(false);
    expect(animalSchema.safeParse({ species_id: SPECIES, birth_date: "2999-01-01" }).success).toBe(false);
    const ok = animalSchema.parse({ species_id: SPECIES, name: "  Luna ", microchip: "", tag_number: "" });
    expect(ok.name).toBe("Luna");
    expect(ok.microchip).toBeNull();
    expect(ok.health_status).toBe("healthy");
  });
  it("tratamiento requiere el profesional que lo indicó", () => {
    const base = { animal_id: SPECIES, kind: "treatment", event_date: "2026-12-01" };
    expect(healthEventSchema.safeParse(base).success).toBe(false);
    expect(healthEventSchema.safeParse({ ...base, prescribed_by: "Dra. X" }).success).toBe(true);
    expect(healthEventSchema.safeParse({ ...base, kind: "vaccination", next_due_date: "2026-11-01" }).success).toBe(false);
  });
  it("inspección: animal o grupo, rangos clínicos", () => {
    expect(inspectionSchema.safeParse({ kind: "individual" }).success).toBe(false);
    expect(inspectionSchema.safeParse({ kind: "group", group_label: "Lote 3", body_condition: "7" }).success).toBe(false);
    expect(inspectionSchema.safeParse({ kind: "biosecurity" }).success).toBe(true);
  });
  it("Intelligence limita el tamaño de la consulta", () => {
    expect(analyzeRequestSchema.safeParse({ text: "corto" }).success).toBe(false);
    expect(analyzeRequestSchema.safeParse({ text: "x".repeat(6001) }).success).toBe(false);
    expect(analyzeRequestSchema.safeParse({ text: "Vaca con cojera en miembro posterior izquierdo" }).success).toBe(true);
  });
});
