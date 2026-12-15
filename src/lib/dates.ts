/** Utilidades de fechas "de calendario" (YYYY-MM-DD) en la zona horaria de la organización. */

export function todayIn(timeZone = "America/Argentina/Cordoba", now = new Date()): string {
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

/** Lunes de la semana ISO de la fecha dada. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0, 12)).toISOString().slice(0, 10);
}

export function isIsoDate(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T12:00:00Z`).getTime());
}

/** "Vence hoy", "Venció hace 3 días", "En 5 días". */
export function relativeDue(due: string, today: string): string {
  const d = diffDays(due, today);
  if (d === 0) return "Hoy";
  if (d === 1) return "Mañana";
  if (d === -1) return "Ayer";
  return d < 0 ? `Hace ${-d} días` : `En ${d} días`;
}

/** Desfase (minutos) de una zona horaria respecto de UTC en un instante dado. */
function tzOffsetMinutes(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** "2026-12-20" a las `hour` hs en la zona del negocio → ISO UTC. */
export function zonedDateToIso(date: string, timeZone: string, hour = 18): string {
  const guess = new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
  return new Date(guess.getTime() - tzOffsetMinutes(timeZone, guess) * 60_000).toISOString();
}

/** ISO → "YYYY-MM-DD" en la zona del negocio (para inputs type=date). */
export function isoToZonedDate(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "";
  return todayIn(timeZone, new Date(iso));
}

/** ¿El instante ya pasó? (Para componentes de servidor: se evalúa en cada pedido.) */
export function isPast(iso: string | null | undefined): boolean {
  return Boolean(iso) && new Date(iso!).getTime() < Date.now();
}

/** Instante actual en ISO, más `days` días (para filtros de componentes de servidor). */
export function isoFromNow(days = 0): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

/** Fecha y hora "YYYY-MM-DD HH:mm" en la zona del negocio (para exportaciones). */
export function zonedDateTime(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
