/** Calendar helpers operating on ISO dates (YYYY-MM-DD) and month keys (YYYY-MM). */

export interface DateRange {
  from: string; // inclusive YYYY-MM-DD
  to: string; // inclusive YYYY-MM-DD
}

export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function monthKey(date: string): string {
  return date.slice(0, 7);
}

export function addMonths(ym: string, n: number): string {
  const [y, m] = ym.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export function monthsBetween(fromYm: string, toYm: string): string[] {
  const out: string[] = [];
  let cur = fromYm;
  while (cur <= toYm) {
    out.push(cur);
    cur = addMonths(cur, 1);
  }
  return out;
}

export function lastNMonths(endYm: string, n: number): string[] {
  return monthsBetween(addMonths(endYm, -(n - 1)), endYm);
}

export function addDays(date: string, n: number): string {
  const d = parseISODate(date);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseISODate(b).getTime() - parseISODate(a).getTime()) / 86_400_000);
}

export function inRange(date: string, range: DateRange): boolean {
  const d = date.slice(0, 10);
  return d >= range.from && d <= range.to;
}

export function monthEnd(ym: string): string {
  return addDays(`${addMonths(ym, 1)}-01`, -1);
}

export type PeriodPreset = "this_month" | "last_month" | "last_30" | "last_90" | "this_year" | "last_12m";

export const PERIOD_LABELS: Record<PeriodPreset, string> = {
  this_month: "Este mes",
  last_month: "Mes anterior",
  last_30: "Últimos 30 días",
  last_90: "Últimos 90 días",
  this_year: "Este año",
  last_12m: "Últimos 12 meses",
};

/**
 * Resolves a preset into the current range and an equivalent previous range
 * (same length; for month-to-date compares against the same days last month).
 */
export function resolvePeriod(preset: PeriodPreset, today: string): { current: DateRange; previous: DateRange } {
  const ym = monthKey(today);
  switch (preset) {
    case "this_month": {
      const from = `${ym}-01`;
      const elapsed = daysBetween(from, today);
      const prevFrom = `${addMonths(ym, -1)}-01`;
      const prevTo = [addDays(prevFrom, elapsed), monthEnd(addMonths(ym, -1))].sort()[0];
      return { current: { from, to: today }, previous: { from: prevFrom, to: prevTo } };
    }
    case "last_month": {
      const pm = addMonths(ym, -1);
      const ppm = addMonths(ym, -2);
      return {
        current: { from: `${pm}-01`, to: monthEnd(pm) },
        previous: { from: `${ppm}-01`, to: monthEnd(ppm) },
      };
    }
    case "last_30":
    case "last_90": {
      const days = preset === "last_30" ? 30 : 90;
      const from = addDays(today, -(days - 1));
      return {
        current: { from, to: today },
        previous: { from: addDays(from, -days), to: addDays(from, -1) },
      };
    }
    case "this_year": {
      const y = Number(today.slice(0, 4));
      const from = `${y}-01-01`;
      const elapsed = daysBetween(from, today);
      const prevFrom = `${y - 1}-01-01`;
      return { current: { from, to: today }, previous: { from: prevFrom, to: addDays(prevFrom, elapsed) } };
    }
    case "last_12m": {
      const from = `${addMonths(ym, -11)}-01`;
      return {
        current: { from, to: today },
        previous: { from: `${addMonths(ym, -23)}-01`, to: addDays(from, -1) },
      };
    }
  }
}

export function isPeriodPreset(v: unknown): v is PeriodPreset {
  return typeof v === "string" && v in PERIOD_LABELS;
}
