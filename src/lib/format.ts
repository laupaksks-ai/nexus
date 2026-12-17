/**
 * Formatos para Argentina: es-AR, pesos (ARS), DD/MM/AAAA, punto de miles y
 * coma decimal. Zona horaria por defecto: America/Argentina/Cordoba.
 */
export const LOCALE = "es-AR";
export const DEFAULT_TZ = "America/Argentina/Cordoba";

const moneyFmt = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "ARS", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyFmt0 = new Intl.NumberFormat(LOCALE, { style: "currency", currency: "ARS", minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** $ 1.234,50 — `compact` omite los centavos cuando no aportan (tarjetas, gráficos). */
export function formatMoney(value: number | string | null | undefined, opts: { compact?: boolean; sign?: boolean } = {}): string {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return "—";
  const fmt = opts.compact && Number.isInteger(n) ? moneyFmt0 : moneyFmt;
  const s = fmt.format(Math.abs(n)).replace(/\u00a0/g, " ");
  if (n < 0) return `−${s}`;
  return opts.sign && n > 0 ? `+${s}` : s;
}

/** Montos grandes abreviados para ejes: $ 1,2 M, $ 350 mil. */
export function formatMoneyShort(value: number): string {
  const n = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  if (n >= 1_000_000) return `${sign}$ ${formatNumber(n / 1_000_000, 1)} M`;
  if (n >= 1_000) return `${sign}$ ${formatNumber(n / 1_000, 0)} mil`;
  return `${sign}$ ${formatNumber(n, 0)}`;
}

export function formatNumber(value: number | string | null | undefined, maxFractionDigits = 2): string {
  const n = Number(value);
  if (value === null || value === undefined || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: maxFractionDigits }).format(n);
}

const UNIT_SUFFIX = { unit: "u.", kg: "kg", l: "l" } as const;
export function formatQty(value: number | string, unit: keyof typeof UNIT_SUFFIX = "unit"): string {
  return `${formatNumber(value, unit === "unit" ? 0 : 3)} ${UNIT_SUFFIX[unit]}`;
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${formatNumber(value, digits)} %`;
}

/** Variación relativa entre períodos (null si no hay base de comparación). */
export function delta(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** Fechas de calendario (YYYY-MM-DD) → DD/MM/AAAA sin corrimientos de zona. */
export function formatDate(value: string | Date | null | undefined, timeZone = DEFAULT_TZ): string {
  if (!value) return "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-");
    return `${d}/${m}/${y}`;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric", timeZone }).format(date);
}

/** 17/12/2026 14:35 en la zona del comercio. */
export function formatDateTime(value: string | Date | null | undefined, timeZone = DEFAULT_TZ): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone })
    .format(d)
    .replace(",", "");
}

export function formatTime(value: string | Date | null | undefined, timeZone = DEFAULT_TZ): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(d);
}

/** "mié 17/12" para ejes y listas cortas. */
export function formatDayShort(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const wd = new Intl.DateTimeFormat(LOCALE, { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d, 12)));
  return `${wd.replace(".", "")} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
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

/**
 * Interpreta montos escritos a la argentina: "1.234,50", "1234,5", "1234.50".
 * Devuelve null si no es un número válido.
 */
export function parseAmount(input: string | number | null | undefined): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (input === null || input === undefined) return null;
  let s = String(input).trim().replace(/[$\s]/g, "");
  if (s === "") return null;
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // El último separador es el decimal.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (lastDot > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, ""); // "1.500" = mil quinientos
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
