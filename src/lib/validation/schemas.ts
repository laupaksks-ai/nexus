import { z } from "zod";
import { parseAmount } from "@/lib/format";
import { PERMISSIONS } from "@/lib/auth/permissions";

/**
 * Esquemas Zod compartidos por las acciones del servidor (autoritativas) y los
 * formularios. La base de datos vuelve a validar todo con restricciones.
 */

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const requiredText = (min: number, max: number, msg = "Campo obligatorio.") => z.string().trim().min(min, msg).max(max, `Máximo ${max} caracteres.`);

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");
export const optionalDate = z
  .union([isoDate, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));
export const uuid = z.uuid("Identificador inválido.");
export const optionalUuid = z
  .union([uuid, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

/** Checkbox de formulario ("on") o booleano JSON. */
export const checkbox = z
  .union([z.boolean(), z.literal("on"), z.literal("true"), z.literal("false"), z.literal(""), z.null()])
  .optional()
  .transform((v) => v === true || v === "on" || v === "true");

/** Importe en formato argentino ("1.234,50") o número. */
export const money = (opts: { min?: number; max?: number; msg?: string } = {}) =>
  z
    .union([z.number(), z.string()])
    .transform((v) => parseAmount(v))
    .refine((v): v is number => v !== null, opts.msg ?? "Ingresá un importe válido.")
    .refine((v) => v! >= (opts.min ?? 0), `El importe mínimo es ${opts.min ?? 0}.`)
    .refine((v) => v! <= (opts.max ?? 1_000_000_000), "El importe es demasiado alto.")
    .transform((v) => Math.round(v! * 100) / 100);

export const optionalMoney = (max = 1_000_000_000) =>
  z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : parseAmount(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= max), "Importe inválido.")
    .transform((v) => (v === null ? null : Math.round(v * 100) / 100));

export const quantity = (opts: { min?: number; allowZero?: boolean; allowNegative?: boolean } = {}) =>
  z
    .union([z.number(), z.string()])
    .transform((v) => parseAmount(v))
    .refine((v): v is number => v !== null, "Ingresá una cantidad válida.")
    .refine((v) => opts.allowNegative || v! >= 0, "La cantidad no puede ser negativa.")
    .refine((v) => opts.allowZero || v !== 0, "La cantidad no puede ser cero.")
    .refine((v) => Math.abs(v!) <= 1_000_000, "Cantidad demasiado grande.")
    .transform((v) => Math.round(v! * 1000) / 1000);

const optionalInt = (min: number, max: number) =>
  z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : Number(v)))
    .refine((v) => v === null || (Number.isInteger(v) && v >= min && v <= max), `Debe ser un número entre ${min} y ${max}.`);

// --- Autenticación -------------------------------------------------------------
export const emailSchema = z.email("Correo electrónico inválido.").trim().toLowerCase();
export const passwordSchema = z
  .string()
  .min(8, "Mínimo 8 caracteres.")
  .max(72, "Máximo 72 caracteres.")
  .regex(/[A-Za-z]/, "Debe incluir letras.")
  .regex(/\d/, "Debe incluir al menos un número.");

export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Ingresá tu nombre.").max(120),
  email: emailSchema,
  password: passwordSchema,
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Ingresá tu contraseña."),
});

// --- Comercio y equipo -----------------------------------------------------------
export const organizationSchema = z.object({
  name: requiredText(2, 80, "Ingresá el nombre del comercio (mínimo 2 caracteres)."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$/, "Solo minúsculas, números y guiones (3 a 48 caracteres)."),
});

export const TIMEZONES = [
  "America/Argentina/Cordoba",
  "America/Argentina/Buenos_Aires",
  "America/Argentina/Mendoza",
  "America/Argentina/Salta",
  "America/Argentina/Tucuman",
  "America/Argentina/Ushuaia",
] as const;

export const organizationUpdateSchema = z.object({
  name: requiredText(2, 80, "Ingresá el nombre del comercio."),
  legal_name: optionalText(120),
  tax_id: z
    .string()
    .trim()
    .transform((v) => v.replace(/[^\d]/g, ""))
    .refine((v) => v === "" || v.length === 11, "El CUIT tiene 11 dígitos.")
    .transform((v) => (v === "" ? null : v))
    .optional()
    .transform((v) => v ?? null),
  address: optionalText(200),
  phone: optionalText(40),
  timezone: z.enum(TIMEZONES, "Zona horaria inválida."),
  receipt_footer: optionalText(300),
});

export const businessRulesSchema = z.object({
  allow_negative_stock: checkbox,
  expiry_warning_days: optionalInt(1, 365).refine((v) => v !== null, "Obligatorio."),
  no_movement_days: optionalInt(7, 365).refine((v) => v !== null, "Obligatorio."),
  expense_alert_amount: optionalMoney(),
  cash_diff_tolerance: money({ min: 0 }),
});

export const NOTIFICATION_KINDS = ["low_stock", "out_of_stock", "expiring", "expired", "cash_difference", "high_expense", "no_movement"] as const;

export const memberRoles = ["admin", "manager"] as const;
export const inviteSchema = z.object({ email: emailSchema, role: z.enum(memberRoles, "Rol inválido.") });
export const roleChangeSchema = z.object({ userId: uuid, role: z.enum(memberRoles) });
export const permissionToggleSchema = z.object({
  role: z.enum(["manager"]),
  permission: z.enum(PERMISSIONS),
  enabled: z.boolean(),
});

export const profileSchema = z.object({
  full_name: requiredText(2, 120, "Ingresá tu nombre."),
});

// --- Catálogo -----------------------------------------------------------------------
export const productUnits = ["unit", "kg", "l"] as const;

export const productSchema = z
  .object({
    name: requiredText(2, 120, "Ingresá el nombre del producto."),
    code: optionalText(40),
    barcode: z
      .string()
      .trim()
      .refine((v) => v === "" || /^[0-9A-Za-z\-.]{3,64}$/.test(v), "Código de barras inválido.")
      .transform((v) => (v === "" ? null : v))
      .optional()
      .transform((v) => v ?? null),
    category_id: optionalUuid,
    brand: optionalText(60),
    description: optionalText(1000),
    image_url: z
      .string()
      .trim()
      .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "La imagen debe ser una dirección https://.")
      .transform((v) => (v === "" ? null : v))
      .optional()
      .transform((v) => v ?? null),
    unit: z.enum(productUnits).default("unit"),
    cost_price: money({ min: 0 }),
    sale_price: money({ min: 0, msg: "Ingresá el precio de venta." }),
    min_stock: quantity({ allowZero: true }),
    supplier_id: optionalUuid,
    tracks_expiry: checkbox,
    active: checkbox,
  })
  .refine((v) => v.sale_price > 0, { message: "El precio de venta debe ser mayor a cero.", path: ["sale_price"] });

export const initialStockSchema = z.object({
  initial_stock: z
    .union([z.string(), z.number(), z.null()])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? 0 : parseAmount(v)))
    .refine((v) => v !== null && v >= 0 && v <= 1_000_000, "Stock inicial inválido."),
  expires_on: optionalDate,
});

export const categorySchema = z.object({
  name: requiredText(1, 60, "Ingresá el nombre."),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
});

export const supplierSchema = z.object({
  name: requiredText(2, 100, "Ingresá el nombre comercial."),
  contact_name: optionalText(100),
  phone: optionalText(40),
  email: z
    .string()
    .trim()
    .refine((v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Correo inválido.")
    .transform((v) => (v === "" ? null : v.toLowerCase()))
    .optional()
    .transform((v) => v ?? null),
  address: optionalText(200),
  tax_id: optionalText(20),
  notes: optionalText(1000),
});

export const paymentKinds = ["cash", "transfer", "card", "other"] as const;
export const paymentMethodSchema = z.object({
  name: requiredText(2, 40, "Ingresá un nombre."),
  kind: z.enum(paymentKinds, "Tipo inválido."),
});

// --- Inventario ------------------------------------------------------------------------
export const adjustmentTypes = ["entry", "return", "loss", "breakage", "expired", "supplier_return", "adjustment", "count"] as const;
export type AdjustmentType = (typeof adjustmentTypes)[number];

export const stockAdjustmentSchema = z
  .object({
    product_id: uuid,
    type: z.enum(adjustmentTypes, "Tipo de movimiento inválido."),
    quantity: quantity({ allowZero: true, allowNegative: true }),
    reason: optionalText(300),
    unit_cost: optionalMoney(),
    lot_code: optionalText(40),
    expires_on: optionalDate,
  })
  .superRefine((v, ctx) => {
    if (v.type === "adjustment" && v.quantity === 0) ctx.addIssue({ code: "custom", path: ["quantity"], message: "El ajuste no puede ser cero." });
    if (v.type === "count" && v.quantity < 0) ctx.addIssue({ code: "custom", path: ["quantity"], message: "El conteo no puede ser negativo." });
    if (v.type !== "adjustment" && v.type !== "count" && v.quantity <= 0) ctx.addIssue({ code: "custom", path: ["quantity"], message: "Ingresá una cantidad mayor a cero." });
    if (["adjustment", "count", "loss", "breakage", "expired", "supplier_return"].includes(v.type) && (v.reason ?? "").length < 3)
      ctx.addIssue({ code: "custom", path: ["reason"], message: "Indicá el motivo." });
  });

// --- Caja -------------------------------------------------------------------------------
export const openCashSchema = z.object({
  register_id: uuid,
  opening_amount: money({ min: 0 }),
  notes: optionalText(500),
});

export const cashMovementTypes = ["income", "expense", "withdrawal", "deposit"] as const;
export const cashMovementSchema = z.object({
  session_id: uuid,
  type: z.enum(cashMovementTypes),
  amount: money({ min: 0.01 }),
  description: requiredText(3, 300, "Describí el movimiento."),
  category_id: optionalUuid,
});

export const closeCashSchema = z.object({
  session_id: uuid,
  counted: money({ min: 0 }),
  notes: optionalText(1000),
});

// --- Ventas -------------------------------------------------------------------------------
export const saleItemInput = z.union([
  z.object({
    product_id: uuid,
    quantity: z.number().positive().max(100_000),
    discount: z.number().min(0).max(1_000_000_000).default(0),
  }),
  z.object({
    product_id: z.null(),
    description: z.string().trim().min(1).max(120),
    unit_price: z.number().positive().max(1_000_000_000),
    quantity: z.number().positive().max(100_000),
    discount: z.number().min(0).max(1_000_000_000).default(0),
  }),
]);

export const saleInputSchema = z.object({
  client_uuid: uuid,
  items: z.array(saleItemInput).min(1, "Agregá al menos un producto.").max(300),
  payments: z
    .array(z.object({ method_id: uuid, amount: z.number().positive().max(1_000_000_000) }))
    .min(1, "Indicá el medio de pago.")
    .max(6),
  discount: z.number().min(0).max(1_000_000_000).default(0),
  notes: z.string().trim().max(500).nullable().default(null),
});
export type SaleInput = z.input<typeof saleInputSchema>;

export const cancelSaleSchema = z.object({
  sale_id: uuid,
  reason: requiredText(5, 300, "Indicá el motivo de la anulación (mínimo 5 caracteres)."),
});


// --- Compras ------------------------------------------------------------------------------
export const purchaseItemInput = z.object({
  product_id: uuid,
  quantity: z.number().positive("La cantidad debe ser mayor a cero.").max(1_000_000),
  unit_cost: z.number().min(0, "El costo no puede ser negativo.").max(1_000_000_000),
  lot_code: z.string().trim().max(40).nullable().default(null),
  expires_on: isoDate.nullable().default(null),
});

export const purchaseInputSchema = z
  .object({
    client_uuid: uuid,
    supplier_id: uuid,
    items: z.array(purchaseItemInput).min(1, "Agregá al menos un producto.").max(300, "Máximo 300 productos por compra."),
    receive: z.boolean().default(true),
    update_costs: z.boolean().default(true),
    invoice_number: z.string().trim().max(40).nullable().default(null),
    invoice_date: isoDate.nullable().default(null),
    due_date: isoDate.nullable().default(null),
    notes: z.string().trim().max(1000).nullable().default(null),
    paid_amount: z.number().min(0).max(1_000_000_000).default(0),
    method_id: uuid.nullable().default(null),
    from_cash: z.boolean().default(false),
    session_id: uuid.nullable().default(null),
  })
  .superRefine((v, ctx) => {
    if (v.paid_amount > 0 && !v.method_id) ctx.addIssue({ code: "custom", path: ["method_id"], message: "Elegí con qué pagaste." });
    const total = v.items.reduce((s, i) => s + Math.round(i.quantity * i.unit_cost * 100) / 100, 0);
    if (v.paid_amount > Math.round(total * 100) / 100 + 0.001) ctx.addIssue({ code: "custom", path: ["paid_amount"], message: "El pago no puede superar el total de la compra." });
  });
export type PurchaseInput = z.input<typeof purchaseInputSchema>;

export const supplierPaymentSchema = z.object({
  purchase_id: uuid,
  amount: money({ min: 0.01 }),
  method_id: uuid,
  from_cash: checkbox,
  session_id: optionalUuid,
  notes: optionalText(300),
});

export const cancelPurchaseSchema = z.object({
  purchase_id: uuid,
  reason: requiredText(3, 300, "Indicá el motivo (mínimo 3 caracteres)."),
});

// --- Finanzas -----------------------------------------------------------------------------
export const financeMovementSchema = z.object({
  kind: z.enum(["income", "expense"], "Tipo inválido."),
  category_id: uuid,
  amount: money({ min: 0.01 }),
  method_id: optionalUuid,
  occurred_on: isoDate,
  description: requiredText(3, 300, "Describí el movimiento."),
  from_cash: checkbox,
  session_id: optionalUuid,
});

export const voidFinanceSchema = z.object({
  id: uuid,
  reason: requiredText(3, 300, "Indicá el motivo (mínimo 3 caracteres)."),
});

export const financeCategorySchema = z.object({
  kind: z.enum(["income", "expense"], "Tipo inválido."),
  name: requiredText(2, 60, "Ingresá un nombre (2 a 60 caracteres)."),
});
