/**
 * Teléfonos argentinos. normalizePhone() es el espejo de public.normalize_phone()
 * (supabase/migrations/20261215000002_operations.sql): devuelve área + número
 * (10 dígitos) sin prefijos internacionales, 9 de celulares, 0 ni 15.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  let d = (input ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length > 10 && d.startsWith("54")) {
    d = d.slice(2);
    if (d.length > 10 && d.startsWith("9")) d = d.slice(1);
  }
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 12) {
    if (d.slice(2, 4) === "15") d = d.slice(0, 2) + d.slice(4);
    else if (d.slice(3, 5) === "15") d = d.slice(0, 3) + d.slice(5);
    else if (d.slice(4, 6) === "15") d = d.slice(0, 4) + d.slice(6);
  }
  d = d.slice(-10);
  return d.length > 0 ? d : null;
}

/**
 * Número en formato internacional para WhatsApp (E.164 sin "+"): 549 + área + número.
 * Devuelve null si el número no tiene los 10 dígitos de área + número.
 */
export function toWhatsAppNumber(input: string | null | undefined): string | null {
  const n = normalizePhone(input);
  return n && n.length === 10 ? `549${n}` : null;
}
