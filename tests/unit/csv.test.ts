import { describe, expect, it } from "vitest";
import { normalizeHeader, parseCsv, toCsv } from "@/lib/csv";

describe("CSV", () => {
  it("lee lo que exporta (separador ;, comillas y prevención de fórmulas)", () => {
    const csv = toCsv(["Nombre", "Precio"], [["Alfajor; triple", 800.5], ["=HACK()", 1]]);
    expect(parseCsv(csv)).toEqual([
      ["Nombre", "Precio"],
      ["Alfajor; triple", "800,5"],
      ["=HACK()", "1"],
    ]);
  });
  it("acepta coma como separador y descarta filas vacías", () => {
    expect(parseCsv('a,b\n"x, y",2\n\n')).toEqual([
      ["a", "b"],
      ["x, y", "2"],
    ]);
  });
  it("normaliza encabezados", () => {
    expect(normalizeHeader(" Código de barras ")).toBe("codigo_de_barras");
    expect(normalizeHeader("Precio Venta")).toBe("precio_venta");
  });
});

import { ilikeAny } from "@/lib/search";
describe("búsqueda", () => {
  it("no permite inyectar sintaxis de filtros", () => {
    expect(ilikeAny("coca, cola)", ["name", "code"])).toBe("name.ilike.*coca cola*,code.ilike.*coca cola*");
    expect(ilikeAny("  %%  ", ["name"])).toBeNull();
  });
});
