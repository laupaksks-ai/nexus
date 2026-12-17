import type { CashMovementType, PaymentKind, ProductUnit, StockMovementType } from "@/types/domain";

export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
  card: "Tarjeta",
  other: "Otro",
};

export const UNIT_LABELS: Record<ProductUnit, string> = { unit: "Unidad", kg: "Kilogramo", l: "Litro" };

export const STOCK_MOVEMENT_LABELS: Record<StockMovementType, { label: string; tone: "in" | "out" | "neutral" }> = {
  entry: { label: "Ingreso", tone: "in" },
  purchase: { label: "Compra", tone: "in" },
  sale: { label: "Venta", tone: "out" },
  sale_cancel: { label: "Anulación de venta", tone: "in" },
  return: { label: "Devolución de cliente", tone: "in" },
  supplier_return: { label: "Devolución a proveedor", tone: "out" },
  adjustment: { label: "Ajuste", tone: "neutral" },
  count: { label: "Conteo físico", tone: "neutral" },
  loss: { label: "Pérdida / faltante", tone: "out" },
  breakage: { label: "Rotura", tone: "out" },
  expired: { label: "Vencido / descarte", tone: "out" },
};

/** Tipos de movimiento manual de inventario, con ayuda para el formulario. */
export const ADJUSTMENT_OPTIONS = [
  { value: "entry", label: "Ingreso de mercadería", hint: "Suma stock (opcional: costo, lote y vencimiento)." },
  { value: "count", label: "Conteo físico", hint: "Ingresá lo que contaste: se registra la diferencia." },
  { value: "adjustment", label: "Ajuste (+/−)", hint: "Corrección con signo: 2 suma, −2 resta." },
  { value: "loss", label: "Pérdida / faltante", hint: "Resta stock." },
  { value: "breakage", label: "Rotura", hint: "Resta stock." },
  { value: "expired", label: "Vencido / descarte", hint: "Resta stock (consume el lote elegido o el que vence primero)." },
  { value: "return", label: "Devolución de cliente", hint: "Suma stock." },
  { value: "supplier_return", label: "Devolución a proveedor", hint: "Resta stock." },
] as const;

export const CASH_MOVEMENT_LABELS: Record<CashMovementType, string> = {
  opening: "Apertura",
  sale: "Venta en efectivo",
  sale_cancel: "Anulación de venta",
  income: "Ingreso",
  expense: "Gasto",
  withdrawal: "Retiro",
  deposit: "Refuerzo de cambio",
  supplier_payment: "Pago a proveedor",
};

export const FINANCE_SOURCE_LABELS: Record<string, string> = {
  manual: "Carga manual",
  sale: "Venta",
  sale_cancel: "Anulación de venta",
  purchase: "Compra",
  supplier_payment: "Pago a proveedor",
  cash: "Caja",
  reversal: "Anulación",
};
