/**
 * Lógica pura del carrito del punto de venta. Replica exactamente el cálculo
 * de public.create_sale (redondeos incluidos) para que lo que ve el cajero sea
 * lo que registra la base. La base igual recalcula todo con sus precios.
 */
import type { PaymentKind, ProductUnit } from "@/types/domain";

export interface CartLine {
  key: string;
  productId: string | null; // null = ítem "Varios" con precio manual
  name: string;
  unit: ProductUnit;
  price: number;
  quantity: number;
  discount: number; // descuento de la línea, en pesos
  stock: number | null;
}

export interface PaymentLine {
  methodId: string;
  kind: PaymentKind;
  amount: number;
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

export const lineTotal = (l: Pick<CartLine, "price" | "quantity" | "discount">) => round2(round2(l.price * l.quantity) - l.discount);

export function cartTotals(lines: CartLine[], globalDiscount: number) {
  const gross = round2(lines.reduce((s, l) => s + round2(l.price * l.quantity), 0));
  const subtotal = round2(lines.reduce((s, l) => s + lineTotal(l), 0));
  const lineDiscounts = round2(gross - subtotal);
  const discount = Math.min(Math.max(round2(globalDiscount), 0), subtotal);
  const total = round2(subtotal - discount);
  const items = round3(lines.reduce((s, l) => s + l.quantity, 0));
  return { gross, subtotal, lineDiscounts, discount, total, items };
}

/**
 * Estado del cobro: cuánto se cubrió, cuánto falta y el vuelto. Solo el
 * efectivo da vuelto; los demás medios no pueden superar el total.
 */
export function paymentStatus(total: number, payments: PaymentLine[]) {
  const paid = round2(payments.reduce((s, p) => s + (p.amount > 0 ? p.amount : 0), 0));
  const nonCash = round2(payments.filter((p) => p.kind !== "cash").reduce((s, p) => s + (p.amount > 0 ? p.amount : 0), 0));
  const hasCash = payments.some((p) => p.kind === "cash" && p.amount > 0);
  const missing = round2(Math.max(total - paid, 0));
  const change = hasCash ? round2(Math.max(paid - total, 0)) : 0;
  const nonCashExceeds = nonCash > total;
  const overpaidWithoutCash = !hasCash && paid > total;
  const ok = total > 0 && missing === 0 && !nonCashExceeds && !overpaidWithoutCash;
  return { paid, missing, change, ok, nonCashExceeds: nonCashExceeds || overpaidWithoutCash };
}

/** Billetes sugeridos para "Paga con": el total exacto y los redondeos más comunes. */
export function suggestedCash(total: number): number[] {
  if (total <= 0) return [];
  const out = new Set<number>([total]);
  for (const step of [100, 500, 1000, 2000, 10000, 20000]) {
    const v = Math.ceil(total / step) * step;
    if (v > total) out.add(v);
  }
  return [...out].sort((a, b) => a - b).slice(0, 5);
}

/** "3*7790895000997" o "3x coca" → cantidad 3 y el resto como búsqueda. */
export function parseQuantityPrefix(input: string): { quantity: number; term: string } {
  const m = /^\s*(\d+(?:[.,]\d{1,3})?)\s*[*xX]\s*(.+)$/.exec(input);
  if (!m) return { quantity: 1, term: input.trim() };
  const q = Number(m[1].replace(",", "."));
  return { quantity: q > 0 ? q : 1, term: m[2].trim() };
}

export const normalizeText = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export interface SearchableProduct {
  id: string;
  name: string;
  code: string;
  barcode: string | null;
  brand: string | null;
}

/** Coincidencia exacta por código de barras o código interno (lector / tipeo). */
export function exactMatch<T extends SearchableProduct>(products: T[], term: string): T | null {
  const t = term.trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  return products.find((p) => p.barcode === t) ?? products.find((p) => p.code.toLowerCase() === lower) ?? null;
}

/** Búsqueda por palabras (sin acentos): todas deben aparecer en nombre, marca o códigos. */
export function searchProducts<T extends SearchableProduct>(products: T[], term: string, limit = 30): T[] {
  const words = normalizeText(term).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { p: T; score: number }[] = [];
  for (const p of products) {
    const name = normalizeText(p.name);
    const hay = `${name} ${normalizeText(p.brand ?? "")} ${p.code.toLowerCase()} ${p.barcode ?? ""}`;
    if (!words.every((w) => hay.includes(w))) continue;
    const score = (name.startsWith(words[0]) ? 0 : 1) + (p.barcode?.startsWith(words[0]) || p.code.toLowerCase().startsWith(words[0]) ? -1 : 0);
    scored.push({ p, score });
    if (scored.length > 400) break;
  }
  return scored
    .sort((a, b) => a.score - b.score || a.p.name.localeCompare(b.p.name, "es"))
    .slice(0, limit)
    .map((x) => x.p);
}

/** Agrega (o suma) un producto al carrito. Los pesables no se agrupan si se escanean de nuevo con otra cantidad. */
export function addToCart(lines: CartLine[], product: { id: string; name: string; unit: ProductUnit; price: number; stock: number }, quantity: number): CartLine[] {
  const qty = product.unit === "unit" ? Math.max(1, Math.round(quantity)) : round3(quantity);
  const idx = lines.findIndex((l) => l.productId === product.id);
  if (idx >= 0) {
    const next = [...lines];
    next[idx] = { ...next[idx], quantity: round3(next[idx].quantity + qty) };
    // El último agregado queda arriba para verlo enseguida.
    const [moved] = next.splice(idx, 1);
    return [moved, ...next];
  }
  return [
    { key: `${product.id}-${Date.now()}`, productId: product.id, name: product.name, unit: product.unit, price: product.price, quantity: qty, discount: 0, stock: product.stock },
    ...lines,
  ];
}
