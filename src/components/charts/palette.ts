/**
 * Paleta categórica para gráficos (superficie oscura de KIOSKO NEXUS, #0d1520).
 * Validada con el validador de dataviz: banda de luminosidad, croma, separación
 * para daltonismo (ΔE ≥ 12.8) y visión normal, y contraste ≥ 3:1 — todo PASS.
 * Orden fijo, nunca ciclado. Máximo 3 series por gráfico.
 * Nota: el verde esmeralda de la marca NO se usa para series, para no confundirlo
 * con el estado "saludable".
 */
export const SERIES = {
  1: "#338ced", // azul    — serie principal / magnitud
  2: "#e76624", // naranja — comparación
  3: "#00a888", // aqua    — derivada
} as const;

export const CHART_INK = {
  grid: "rgba(255,255,255,0.06)",
  axis: "rgba(225,232,245,0.55)",
  surface: "#0d1520",
};
