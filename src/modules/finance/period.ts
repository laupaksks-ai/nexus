import { addDays, diffDays, isIsoDate, startOfMonth, todayIn, zonedDateToIso } from "@/lib/dates";

export const PERIOD_PRESETS = [
  { key: "today", label: "Hoy" },
  { key: "7d", label: "7 días" },
  { key: "month", label: "Este mes" },
  { key: "last_month", label: "Mes anterior" },
  { key: "90d", label: "90 días" },
  { key: "year", label: "Este año" },
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]["key"];

export type Bucket = "day" | "week" | "month";

export interface Period {
  /** Fechas de calendario inclusivas en la zona del negocio. */
  from: string;
  to: string;
  preset: PeriodPreset | "custom";
  /** Rango semiabierto [fromIso, toIso) para la base. */
  fromIso: string;
  toIso: string;
  days: number;
  bucket: Bucket;
  /** Período anterior de la misma duración, para comparar. */
  previous: { from: string; to: string; fromIso: string; toIso: string };
}

const MAX_DAYS = 3660;

function range(from: string, to: string, tz: string) {
  return { from, to, fromIso: zonedDateToIso(from, tz, 0), toIso: zonedDateToIso(addDays(to, 1), tz, 0) };
}

/**
 * Resuelve el período pedido por la URL (?period=… o ?from=&to=) a fechas
 * del negocio. Cualquier valor inválido vuelve a "este mes".
 */
export function resolvePeriod(sp: Record<string, string | string[] | undefined>, tz: string, now = new Date()): Period {
  const today = todayIn(tz, now);
  const presetParam = typeof sp.period === "string" ? sp.period : undefined;
  let from: string;
  let to = today;
  let preset: Period["preset"] = "month";

  if (isIsoDate(sp.from) && isIsoDate(sp.to) && sp.from <= sp.to && diffDays(sp.to, sp.from) < MAX_DAYS) {
    from = sp.from;
    to = sp.to;
    preset = "custom";
  } else {
    preset = PERIOD_PRESETS.some((p) => p.key === presetParam) ? (presetParam as PeriodPreset) : "month";
    switch (preset) {
      case "today":
        from = today;
        break;
      case "7d":
        from = addDays(today, -6);
        break;
      case "90d":
        from = addDays(today, -89);
        break;
      case "year":
        from = `${today.slice(0, 4)}-01-01`;
        break;
      case "last_month": {
        const firstThis = startOfMonth(today);
        to = addDays(firstThis, -1);
        from = startOfMonth(to);
        break;
      }
      default:
        from = startOfMonth(today);
    }
  }

  const days = diffDays(to, from) + 1;
  const bucket: Bucket = days <= 45 ? "day" : days <= 200 ? "week" : "month";
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(prevTo, -(days - 1));
  return { ...range(from, to, tz), preset, days, bucket, previous: range(prevFrom, prevTo, tz) };
}

/** Parámetros de URL que representan el período (para enlaces y exportaciones). */
export function periodParams(p: Period): Record<string, string> {
  return p.preset === "custom" ? { from: p.from, to: p.to } : { period: p.preset };
}
