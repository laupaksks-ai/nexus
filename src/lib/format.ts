const LOCALE = "es-AR";

export function formatNumber(value: number, maxFractionDigits = 2): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: maxFractionDigits }).format(value);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(LOCALE, {
    style: "percent",
    maximumFractionDigits: digits,
    signDisplay: "auto",
  }).format(value);
}

/** Dates stored as YYYY-MM-DD are rendered without timezone shifts. */
export function formatDate(value: string | Date | null | undefined, style: "short" | "long" = "short"): string {
  if (!value) return "—";
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(LOCALE, style === "long" ? { dateStyle: "long" } : { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

export function formatDateTime(value: string | Date | null | undefined, timeZone?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short", timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short" }).format(d);
  }
}

/** Fecha corta de un timestamp en la zona de la organización. */
export function formatDateIn(value: string | Date | null | undefined, timeZone?: string): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "short", year: "numeric", timeZone }).format(d);
  } catch {
    return formatDate(d);
  }
}

export function formatMonth(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Intl.DateTimeFormat(LOCALE, { month: "short", year: "2-digit" }).format(new Date(y, m - 1, 15));
}

export function initials(name: string | null | undefined): string {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

/** "1 dic – 31 dic" style compact range (es-AR). */
export function formatRange(from: string, to: string) {
  const f = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", year: from.slice(0, 4) !== to.slice(0, 4) ? "numeric" : undefined });
  const d = (s: string) => new Date(`${s}T12:00:00`);
  return `${f.format(d(from))} – ${f.format(d(to))}`;
}

/** Importe en moneda (por defecto pesos argentinos): "$ 12.500,50". */
export function formatMoney(value: number | string | null | undefined, currency = "ARS", fractionDigits?: number): string {
  const n = typeof value === "string" ? Number(value) : value;
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const digits = fractionDigits ?? (Number.isInteger(n) ? 0 : 2);
  return new Intl.NumberFormat(LOCALE, { style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}
