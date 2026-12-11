import { describe, expect, it } from "vitest";
import { renderReport } from "@/server/reports/render";

describe("informes PDF", () => {
  it("genera un PDF válido con todos los tipos de bloque, acentos y firma", async () => {
    const pdf = await renderReport(
      {
        type: "test",
        title: "Informe de prueba — ñandú",
        subtitle: "Establecimiento ficticio",
        sections: [
          { title: "Datos", blocks: [{ type: "kv", items: [["Especie", "Bovino"], ["Temperatura", "39,5 °C"]] }, { type: "chips", items: ["tos", "fiebre"] }] },
          { title: "Lista", blocks: [{ type: "list", items: ["Aislar al animal", "Consultar al veterinario"] }, { type: "notice", tone: "danger", title: "Urgente", text: "Contactar de inmediato." }] },
          { title: "Tabla", blocks: [{ type: "table", head: ["A", "B"], rows: Array.from({ length: 80 }, (_, i) => [`fila ${i}`, "valor"]) }, { type: "table", head: ["X"], rows: [] }] },
        ],
        disclaimer: "Aviso de prueba.",
      },
      { orgName: "Organización ficticia", orgRegion: "Córdoba", isDemo: true, generatedAt: "11/12/2026 10:00", generatedBy: "Usuario de prueba", professionalId: "MP 1234", code: "ABCD-1234-EF01" },
    );
    if (process.env.REPORT_OUT) (await import("node:fs")).writeFileSync(process.env.REPORT_OUT, pdf);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(3000);
    expect((pdf.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length).toBeGreaterThanOrEqual(2);
  }, 30_000);
});
