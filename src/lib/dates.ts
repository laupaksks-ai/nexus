/** Fechas de calendario (YYYY-MM-DD) en la zona horaria del comercio. */
import { DEFAULT_TZ } from "@/lib/format";

export function todayIn(timeZone = DEFAULT_TZ, now = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function diffDays(a: string, b: string): number {
  return Math.round((new Date(`${a}T12:00:00Z`).getTime() - new Date(`${b}T12:00:00Z`).getTime()) / 86_400_000);
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);
}

export function addMonths(date: string, months: number): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, 1, 12)).toISOString().slice(0, 10);
}

export function isIsoDate(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime());
}

/** "Hoy", "Mañana", "Hace 3 días", "En 5 días". */
export function relativeDay(target: string, today: string): string {
  const d = diffDays(target, today);
  if (d === 0) return "Hoy";
  if (d === 1) return "Mañana";
  if (d === -1) return "Ayer";
  return d < 0 ? `Hace ${-d} días` : `En ${d} días`;
}

export const PERIODS = [
  { key: "today", label: "Hoy" },
  { key: "yesterday", label: "Ayer" },
  { key: "7d", label: "Últimos 7 días" },
  { key: "30d", label: "Últimos 30 días" },
  { key: "month", label: "Mes actual" },
  { key: "prev_month", label: "Mes anterior" },
  { key: "custom", label: "Personalizado" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export interface Range {
  key: PeriodKey;
  from: string;
  to: string;
  label: string;
  /** Período inmediatamente anterior, de la misma duración, para comparar. */
  prevFrom: string;
  prevTo: string;
}

/** Resuelve un período de los filtros (Hoy, Ayer, 7 días, …, personalizado). */
export function resolveRange(params: { period?: string; from?: string; to?: string }, today: string): Range {
  const key = (PERIODS.some((p) => p.key === params.period) ? params.period : "today") as PeriodKey;
  let from = today;
  let to = today;
  switch (key) {
    case "yesterday":
      from = to = addDays(today, -1);
      break;
    case "7d":
      from = addDays(today, -6);
      break;
    case "30d":
      from = addDays(today, -29);
      break;
    case "month":
      from = startOfMonth(today);
      break;
    case "prev_month":
      from = addMonths(today, -1);
      to = endOfMonth(from);
      break;
    case "custom":
      if (isIsoDate(params.from) && isIsoDate(params.to) && params.from <= params.to && diffDays(params.to, params.from) <= 3660) {
        from = params.from;
        to = params.to;
      }
      break;
  }
  const len = diffDays(to, from) + 1;
  let prevFrom = addDays(from, -len);
  let prevTo = addDays(from, -1);
  if (key === "month" || key === "prev_month") {
    // Mes contra mes: mismos días del mes anterior.
    prevFrom = addMonths(from, -1);
    prevTo = addDays(prevFrom, Math.min(len, diffDays(endOfMonth(prevFrom), prevFrom) + 1) - 1);
  }
  const label = PERIODS.find((p) => p.key === key)!.label;
  return { key, from, to, label, prevFrom, prevTo };
}

/**
 * Límites en UTC de un rango de días locales, para filtrar columnas timestamptz.
 * Todas las zonas de Argentina están en UTC−3 todo el año (sin horario de verano).
 */
export function dayBounds(from: string, to: string): { start: string; end: string } {
  return { start: `${from}T00:00:00-03:00`, end: `${addDays(to, 1)}T00:00:00-03:00` };
}
