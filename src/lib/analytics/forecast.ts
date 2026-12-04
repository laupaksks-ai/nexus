import { addMonths } from "./dates";

/**
 * Lightweight, explainable forecasting for SMB monthly series.
 *  - < 3 complete months: no forecast (insufficient data).
 *  - 3–23 months: ordinary least squares trend on the last ≤12 months.
 *  - ≥ 24 months: trend × seasonal index per calendar month.
 * 80% prediction intervals come from the residual standard error.
 * These are ESTIMATES: they assume the recent pattern continues.
 */

export interface SeriesPoint {
  month: string;
  value: number;
}

export interface ForecastPoint {
  month: string;
  value: number;
  low: number;
  high: number;
}

export type Confidence = "baja" | "media" | "alta";

export interface Forecast {
  ok: true;
  method: "linear_trend" | "seasonal_trend";
  methodLabel: string;
  history: SeriesPoint[];
  points: ForecastPoint[];
  slopePerMonth: number;
  r2: number;
  n: number;
  confidence: Confidence;
  limitations: string[];
}

export interface ForecastUnavailable {
  ok: false;
  n: number;
  required: number;
  reason: string;
}

const Z80 = 1.2816;
export const MIN_MONTHS = 3;

interface Fit {
  a: number;
  b: number;
  sigma: number;
  r2: number;
  xbar: number;
  sxx: number;
  n: number;
}

export function linearFit(values: number[]): Fit {
  const n = values.length;
  const xbar = (n - 1) / 2;
  const ybar = values.reduce((s, v) => s + v, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (i - xbar) ** 2;
    sxy += (i - xbar) * (values[i] - ybar);
  }
  const b = sxx === 0 ? 0 : sxy / sxx;
  const a = ybar - b * xbar;
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    sse += (values[i] - (a + b * i)) ** 2;
    sst += (values[i] - ybar) ** 2;
  }
  const sigma = n > 2 ? Math.sqrt(sse / (n - 2)) : 0;
  const r2 = sst === 0 ? 1 : Math.max(0, 1 - sse / sst);
  return { a, b, sigma, r2, xbar, sxx, n };
}

function confidenceOf(n: number, r2: number, cv: number): Confidence {
  if (n >= 12 && (r2 >= 0.5 || cv < 0.15)) return "alta";
  if (n >= 6 && (r2 >= 0.25 || cv < 0.3)) return "media";
  return "baja";
}

export function forecastSeries(history: SeriesPoint[], horizon = 3): Forecast | ForecastUnavailable {
  const clean = history.filter((p) => Number.isFinite(p.value));
  // Ignore leading months without activity (business not yet using NEXUS).
  const firstActive = clean.findIndex((p) => p.value !== 0);
  const series = firstActive === -1 ? [] : clean.slice(firstActive);

  if (series.length < MIN_MONTHS) {
    return {
      ok: false,
      n: series.length,
      required: MIN_MONTHS,
      reason: `Se necesitan al menos ${MIN_MONTHS} meses completos con datos para estimar (hay ${series.length}).`,
    };
  }

  const seasonal = series.length >= 24;
  const window = seasonal ? series.slice(-36) : series.slice(-12);
  const values = window.map((p) => p.value);

  let seasonalIndex: Map<string, number> | null = null;
  let base = values;
  if (seasonal) {
    const trend = linearFit(values);
    const ratios = new Map<string, number[]>();
    window.forEach((p, i) => {
      const fitted = trend.a + trend.b * i;
      if (fitted <= 0) return;
      const mm = p.month.slice(5, 7);
      ratios.set(mm, [...(ratios.get(mm) ?? []), p.value / fitted]);
    });
    seasonalIndex = new Map([...ratios.entries()].map(([k, r]) => [k, r.reduce((s, v) => s + v, 0) / r.length]));
    const index = seasonalIndex;
    base = window.map((p) => p.value / (index.get(p.month.slice(5, 7)) || 1));
  }

  const fit = linearFit(base);
  const last = window[window.length - 1].month;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const cv = mean !== 0 ? fit.sigma / Math.abs(mean) : 1;

  const points: ForecastPoint[] = [];
  for (let h = 1; h <= horizon; h++) {
    const x = fit.n - 1 + h;
    const month = addMonths(last, h);
    const idx = seasonalIndex?.get(month.slice(5, 7)) ?? 1;
    const center = (fit.a + fit.b * x) * idx;
    const se = fit.sigma * Math.sqrt(1 + 1 / fit.n + (fit.sxx > 0 ? (x - fit.xbar) ** 2 / fit.sxx : 0)) * idx;
    points.push({
      month,
      value: round(Math.max(0, center)),
      low: round(Math.max(0, center - Z80 * se)),
      high: round(Math.max(0, center + Z80 * se)),
    });
  }

  const confidence = confidenceOf(series.length, fit.r2, cv);
  const limitations = [
    "Supone que el comportamiento reciente se mantiene; no anticipa inflación, cambios de precios, estacionalidad no registrada ni eventos externos.",
    `Basado en ${window.length} meses de historial${seasonal ? " con ajuste estacional" : ""}.`,
    "El rango indica un intervalo de predicción aproximado del 80%.",
  ];
  if (!seasonal) limitations.push("Con menos de 24 meses no se puede modelar la estacionalidad anual.");
  if (confidence === "baja") limitations.push("La variabilidad del historial es alta o hay pocos datos: tomá la estimación con cautela.");

  return {
    ok: true,
    method: seasonal ? "seasonal_trend" : "linear_trend",
    methodLabel: seasonal ? "Tendencia lineal con índice estacional" : "Tendencia lineal (mínimos cuadrados)",
    history: window,
    points,
    slopePerMonth: round(fit.b),
    r2: fit.r2,
    n: window.length,
    confidence,
    limitations,
  };
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

export interface CashflowMonth {
  month: string;
  income: number;
  expenses: number;
  net: number;
  pessimisticNet: number; // low income vs high expenses
  balance: number | null; // projected balance when an opening balance is provided
  pessimisticBalance: number | null;
}

export interface LiquidityAnalysis {
  months: CashflowMonth[];
  risk: "none" | "watch" | "high";
  messages: string[];
}

export function liquidityProjection(
  income: Forecast,
  expenses: Forecast,
  openingBalance: number | null,
): LiquidityAnalysis {
  const months: CashflowMonth[] = [];
  let balance = openingBalance;
  let pessimistic = openingBalance;
  const horizon = Math.min(income.points.length, expenses.points.length);
  for (let i = 0; i < horizon; i++) {
    const inc = income.points[i];
    const exp = expenses.points[i];
    const net = round(inc.value - exp.value);
    const pNet = round(inc.low - exp.high);
    if (balance !== null) balance = round(balance + net);
    if (pessimistic !== null) pessimistic = round(pessimistic + pNet);
    months.push({
      month: inc.month,
      income: inc.value,
      expenses: exp.value,
      net,
      pessimisticNet: pNet,
      balance,
      pessimisticBalance: pessimistic,
    });
  }

  const messages: string[] = [];
  let risk: LiquidityAnalysis["risk"] = "none";
  const negativeNet = months.filter((m) => m.net < 0);
  const negativePessimistic = months.filter((m) => m.pessimisticNet < 0);
  const negativeBalance = months.find((m) => m.balance !== null && m.balance < 0);
  const negativePessBalance = months.find((m) => m.pessimisticBalance !== null && m.pessimisticBalance < 0);

  if (negativeBalance) {
    risk = "high";
    messages.push(`Con el saldo informado, la caja proyectada sería negativa en ${negativeBalance.month}.`);
  } else if (negativeNet.length > 0) {
    risk = "high";
    messages.push(`Los gastos proyectados superan a los ingresos en ${negativeNet.length} de ${months.length} meses.`);
  } else if (negativePessBalance || negativePessimistic.length > 0) {
    risk = "watch";
    messages.push("En un escenario pesimista (ingresos bajos y gastos altos) el resultado mensual podría ser negativo.");
  } else {
    messages.push("No se detectan tensiones de liquidez en el horizonte proyectado.");
  }
  if (openingBalance === null) {
    messages.push("Ingresá tu saldo de caja actual para proyectar el saldo mes a mes.");
  }
  return { months, risk, messages };
}
