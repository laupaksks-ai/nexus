/**
 * Normalización de teléfonos a E.164 (+5491123456789), pensada para Argentina
 * y válida para el resto de Latinoamérica si se ingresa con prefijo "+".
 *
 * Formatos aceptados (AR):
 *   +54 9 11 2345-6789 · 54 9 11 2345 6789 · 011 2345-6789 · 11 2345 6789
 * Números locales de 10 dígitos se asumen celulares (prefijo 9, requerido por
 * WhatsApp). El "15" local no se interpreta: se pide el número sin 0 ni 15.
 */
export function normalizePhone(input: string, defaultCountry = "54"): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/[^\d\s()+.-]/.test(raw)) return null;
  const plus = raw.startsWith("+");
  let digits = raw.replace(/\D/g, "");
  if (!plus && digits.startsWith("00")) digits = digits.slice(2);
  else if (!plus) {
    if (digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length === 10 && defaultCountry === "54") digits = `549${digits}`;
    else if (digits.length === 12 && digits.startsWith("54") && !digits.startsWith("549")) digits = `549${digits.slice(2)}`;
    else if (!digits.startsWith(defaultCountry)) return null;
  } else if (digits.startsWith("54") && digits.length === 12 && !digits.startsWith("549")) {
    digits = `549${digits.slice(2)}`;
  }
  const e164 = `+${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

/** +5491123456789 → +54 9 11 2345-6789 (aproximado, solo presentación). */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = /^\+549(\d{2})(\d{4})(\d{4})$/.exec(e164);
  if (m) return `+54 9 ${m[1]} ${m[2]}-${m[3]}`;
  return e164;
}
