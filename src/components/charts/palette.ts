/**
 * Categorical chart palette (dark surface), validated with the dataviz
 * validator: lightness band, chroma, CVD and normal-vision separation, and
 * 3:1 contrast against the NEXUS card surface (#1c1a24) — all pairs pass.
 * Fixed order; never cycled. Max 3 series per chart.
 */
export const SERIES = {
  1: "#9887ef", // violet  — income / primary series
  2: "#e76624", // orange  — expenses / comparison
  3: "#00a888", // aqua    — net / derived
} as const;

export const CHART_INK = {
  grid: "rgba(255,255,255,0.06)",
  axis: "rgba(235,235,245,0.55)",
  surface: "#1c1a24",
};
