/**
 * Fechas de calendario (YYYY-MM-DD) interpretadas en la zona horaria de la
 * barbería. Se opera con strings para no depender de la zona del servidor.
 */
export type DateString = string;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateString(v: unknown): v is DateString {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Fecha de hoy en la zona horaria indicada. */
export function todayIn(timeZone: string, now: Date = new Date()): DateString {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function addDays(date: DateString, days: number): DateString {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: DateString, to: DateString): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function startOfMonth(date: DateString): DateString {
  return `${date.slice(0, 7)}-01`;
}

export const RANGE_PRESETS = [
  { value: "today", label: "Hoy" },
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "month", label: "Este mes" },
] as const;

export type RangePreset = (typeof RANGE_PRESETS)[number]["value"] | "custom";

export interface DateRange {
  from: DateString;
  to: DateString;
  preset: RangePreset;
}

export const MAX_RANGE_DAYS = 366;

/**
 * Resuelve el rango pedido en la URL (?range=7d o ?from=&to=). Cualquier valor
 * inválido cae en los últimos 30 días.
 */
export function resolveRange(params: { range?: string; from?: string; to?: string }, timeZone: string, now: Date = new Date()): DateRange {
  const today = todayIn(timeZone, now);
  if (isDateString(params.from) && isDateString(params.to)) {
    const span = daysBetween(params.from, params.to);
    if (span >= 0 && span <= MAX_RANGE_DAYS) return { from: params.from, to: params.to, preset: "custom" };
  }
  switch (params.range) {
    case "today":
      return { from: today, to: today, preset: "today" };
    case "7d":
      return { from: addDays(today, -6), to: today, preset: "7d" };
    case "month":
      return { from: startOfMonth(today), to: today, preset: "month" };
    default:
      return { from: addDays(today, -29), to: today, preset: "30d" };
  }
}

/** Período inmediatamente anterior de igual duración. */
export function previousPeriod(range: { from: DateString; to: DateString }): { from: DateString; to: DateString } {
  const days = daysBetween(range.from, range.to) + 1;
  return { from: addDays(range.from, -days), to: addDays(range.to, -days) };
}

/** Variación relativa; null si no hay base para comparar. */
export function relativeChange(current: number | null | undefined, previous: number | null | undefined): number | null {
  if (current == null || previous == null || previous === 0) return null;
  return (current - previous) / previous;
}

const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"] as const;
export const WEEKDAY_LABELS = WEEKDAYS;

/** Día de la semana (0 = domingo) de una fecha de calendario. */
export function weekdayOf(date: DateString): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** Desfase (minutos) de `timeZone` respecto de UTC en el instante dado. */
function offsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/**
 * Convierte una fecha y hora locales de la barbería (YYYY-MM-DD, HH:MM) al
 * instante UTC correspondiente. Funciona con cualquier zona IANA, con o sin
 * horario de verano.
 */
export function zonedToUtc(date: DateString, time: string, timeZone: string): Date {
  const [h, m] = time.split(":").map(Number);
  const guess = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), h, m);
  const first = guess - offsetMinutes(timeZone, new Date(guess)) * 60_000;
  return new Date(guess - offsetMinutes(timeZone, new Date(first)) * 60_000);
}

/** Fecha local (YYYY-MM-DD) de un instante en la zona de la barbería. */
export function dateIn(value: string | Date, timeZone: string): DateString {
  return todayIn(timeZone, new Date(value));
}

/** Hora local HH:MM de un instante en la zona de la barbería. */
export function timeIn(value: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(value));
}
