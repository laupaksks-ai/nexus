/** Cálculos de compras compartidos por el formulario y los tests (redondeo igual que la base). */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Igual que la base: cantidad a 3 decimales, costo a 2, total de la línea a 2. */
export const purchaseLineTotal = (l: { quantity: number; unit_cost: number }) => round2(round3(l.quantity) * round2(l.unit_cost));

export function purchaseTotal(lines: { quantity: number; unit_cost: number }[]): number {
  return round2(lines.reduce((s, l) => s + purchaseLineTotal(l), 0));
}

/** Variación del costo nuevo contra el costo actual del producto (null si no hay base). */
export function costChange(current: number, next: number): number | null {
  if (!(current > 0)) return null;
  return round2(((next - current) / current) * 100);
}

/** Estado de pago de una compra. */
export function paymentState(total: number, paid: number): "paid" | "partial" | "unpaid" {
  if (total <= 0 || paid >= total) return "paid";
  return paid > 0 ? "partial" : "unpaid";
}
