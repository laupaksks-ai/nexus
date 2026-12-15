import { z } from "zod";
import { isoDate, requiredMoney, optionalText, optionalUuid, reasonSchema, requiredText, uuid } from "@/lib/validation/schemas";
import type { Database } from "@/types/database";

type Expense = Database["public"]["Tables"]["expenses"]["Row"];
type Method = Database["public"]["Tables"]["payment_methods"]["Row"];

export type ExpenseCategory = Expense["category"];
export type ExpenseScope = Expense["scope"];
export type MethodKind = Method["kind"];

export const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  "rent",
  "utilities",
  "salaries",
  "taxes",
  "tools",
  "marketing",
  "software",
  "transport",
  "parts_purchase",
  "withdrawal",
  "other",
];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  rent: "Alquiler",
  utilities: "Servicios (luz, internet…)",
  salaries: "Sueldos",
  taxes: "Impuestos",
  tools: "Herramientas",
  marketing: "Publicidad",
  software: "Software",
  transport: "Transporte y envíos",
  parts_purchase: "Compra de repuestos",
  withdrawal: "Retiro del dueño",
  other: "Otros",
};

/** Las compras de repuestos se registran desde Compras (ingresan stock): no se cargan como gasto suelto. */
export const MANUAL_EXPENSE_CATEGORIES = EXPENSE_CATEGORIES.filter((c) => c !== "parts_purchase");

export const SCOPE_LABELS: Record<ExpenseScope, string> = { business: "Del negocio", personal: "Personal" };

export const METHOD_KINDS: readonly MethodKind[] = ["cash", "transfer", "mercadopago", "card", "other"];
export const METHOD_KIND_LABELS: Record<MethodKind, string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
  mercadopago: "Mercado Pago",
  card: "Tarjeta",
  other: "Otro",
};

const idempotencyKey = z.string().regex(/^[0-9a-f-]{36}$/, "Clave inválida.");

export const openCashSchema = z.object({ opening_amount: requiredMoney({ min: 0 }) });
export const closeCashSchema = z.object({ counted_amount: requiredMoney({ min: 0 }), notes: optionalText(1000) });

export const expenseSchema = z.object({
  category: z.enum(MANUAL_EXPENSE_CATEGORIES as [ExpenseCategory, ...ExpenseCategory[]], "Elegí una categoría."),
  scope: z.enum(["business", "personal"]).default("business"),
  description: requiredText(2, 200, "Describí el gasto."),
  amount: requiredMoney({ min: 0.01 }),
  method_id: uuid,
  spent_on: isoDate,
  supplier_id: optionalUuid,
});

const quantity = z.coerce.number().positive("Cantidad inválida.").max(100_000, "Cantidad inválida.");
const price = requiredMoney({ min: 0 });

export const saleItemSchema = z
  .object({
    product_id: optionalUuid,
    description: optionalText(160),
    quantity,
    unit_price: price,
  })
  .refine((i) => i.product_id || i.description, { message: "Elegí un producto o escribí una descripción.", path: ["description"] });

export const saleSchema = z.object({
  customer_id: optionalUuid,
  method_id: uuid,
  notes: optionalText(1000),
  idempotency_key: idempotencyKey,
  items: z.array(saleItemSchema).min(1, "Agregá al menos un ítem.").max(100, "Máximo 100 ítems."),
});

export const purchaseItemSchema = z.object({ product_id: uuid, quantity, unit_cost: price });

export const purchaseSchema = z.object({
  supplier_id: optionalUuid,
  purchased_at: isoDate,
  invoice_ref: optionalText(60),
  notes: optionalText(1000),
  paid_method_id: optionalUuid,
  items: z.array(purchaseItemSchema).min(1, "Agregá al menos un producto.").max(200, "Máximo 200 productos."),
});

export const methodSchema = z.object({
  kind: z.enum(METHOD_KINDS as [MethodKind, ...MethodKind[]], "Elegí el tipo."),
  name: requiredText(2, 40, "Poné un nombre (2 a 40 caracteres)."),
});

export const voidSchema = z.object({ reason: reasonSchema });

/** Total de una lista de ítems, redondeado como en la base (por línea, a centavos). */
export function itemsTotal(items: { quantity: number; unit_price?: number | null; unit_cost?: number | null }[]): number {
  return items.reduce((acc, i) => acc + Math.round(i.quantity * (i.unit_price ?? i.unit_cost ?? 0) * 100) / 100, 0);
}
