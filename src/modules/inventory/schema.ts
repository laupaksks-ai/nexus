import { z } from "zod";
import { checkbox, money, optionalText, optionalUuid, reasonSchema, requiredText } from "@/lib/validation/schemas";

const qty = (min: number) =>
  z
    .union([z.number(), z.string()])
    .transform((v) => Number(String(v).trim().replace(",", ".")))
    .refine((v) => Number.isFinite(v) && v >= min && v <= 1_000_000, "Cantidad inválida.");

export const productSchema = z.object({
  name: requiredText(2, 160, "Ingresá el nombre del producto."),
  sku: optionalText(40),
  category_id: optionalUuid,
  supplier_id: optionalUuid,
  compatible_brand: optionalText(60),
  compatible_model: optionalText(120),
  sale_price: money().transform((v) => v ?? 0),
  min_stock: qty(0).default(0),
  location: optionalText(60),
  is_active: checkbox,
});

/** Alta: además el stock y el costo iniciales (quedan como movimiento "inicial"). */
export const newProductSchema = productSchema.extend({
  purchase_price: money().transform((v) => v ?? 0),
  stock: qty(0).default(0),
});

export const adjustSchema = z.object({
  direction: z.enum(["in", "out"], "Elegí si entra o sale stock."),
  quantity: qty(0.01),
  unit_cost: money(),
  note: reasonSchema,
});

export const nameSchema = z.object({ name: requiredText(2, 60, "Ingresá un nombre.") });
export const supplierSchema = z.object({
  name: requiredText(2, 120, "Ingresá el nombre del proveedor."),
  contact_name: optionalText(120),
  phone: optionalText(40),
  email: z
    .union([z.string().trim().toLowerCase().pipe(z.email("Correo inválido.")), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  notes: optionalText(1000),
});

export const MOVEMENT_LABELS: Record<string, string> = {
  initial: "Stock inicial",
  purchase: "Compra",
  sale: "Venta",
  sale_return: "Devolución de venta",
  purchase_return: "Compra anulada",
  repair_use: "Usado en reparación",
  repair_return: "Devuelto de reparación",
  adjustment: "Ajuste manual",
};
