import { z } from "zod";

/** Shared Zod schemas: used by server actions (authoritative) and client forms. */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");
const uuid = z.uuid("Identificador inválido.");
const optionalUuid = z
  .union([uuid, z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

const money = z.coerce
  .number({ error: "Ingresá un importe válido." })
  .finite()
  .min(0, "No puede ser negativo.")
  .max(999_999_999_999, "Importe demasiado alto.")
  .transform((n) => Math.round(n * 100) / 100);

const quantity = z.coerce
  .number({ error: "Ingresá una cantidad válida." })
  .finite()
  .positive("Debe ser mayor a cero.")
  .max(99_999_999);

export const paymentMethods = ["cash", "debit", "credit", "transfer", "mercadopago", "other"] as const;
const paymentMethod = z
  .union([z.enum(paymentMethods), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

// --- Auth ------------------------------------------------------------------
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

// --- Organization ----------------------------------------------------------
export const organizationSchema = z.object({
  name: z.string().trim().min(2, "Mínimo 2 caracteres.").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$/, "Usá entre 3 y 48 caracteres: letras minúsculas, números y guiones."),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Código de moneda ISO de 3 letras.").default("ARS"),
  industry: optionalText(80),
});

export const organizationUpdateSchema = organizationSchema.omit({ slug: true }).extend({
  timezone: z.string().trim().min(3).max(60),
});

export const inviteSchema = z.object({
  email: emailSchema,
  role: z.enum(["admin", "employee"]),
});

export const roleChangeSchema = z.object({
  userId: uuid,
  role: z.enum(["owner", "admin", "employee"]),
});

export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Ingresá tu nombre.").max(120),
});

// --- Finance ---------------------------------------------------------------
export const transactionSchema = z.object({
  type: z.enum(["income", "expense"]),
  amount: money.refine((n) => n > 0, "Debe ser mayor a cero."),
  occurred_on: isoDate,
  category_id: optionalUuid,
  description: optionalText(300),
  payment_method: paymentMethod,
  customer_id: optionalUuid,
});
export type TransactionInput = z.infer<typeof transactionSchema>;

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Ingresá un nombre.").max(60),
  kind: z.enum(["income", "expense", "product"]),
  color: z
    .union([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});

export const transactionFiltersSchema = z.object({
  from: isoDate.optional().catch(undefined),
  to: isoDate.optional().catch(undefined),
  type: z.enum(["income", "expense"]).optional().catch(undefined),
  category: uuid.optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
});

// --- Customers -------------------------------------------------------------
export const customerSchema = z.object({
  name: z.string().trim().min(1, "Ingresá un nombre.").max(120),
  email: z
    .union([emailSchema, z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  phone: optionalText(40),
  company: optionalText(120),
  tax_id: optionalText(20),
  address: optionalText(200),
  tags: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .transform((v) => {
      const list = Array.isArray(v) ? v : (v ?? "").split(",");
      return [...new Set(list.map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 10).map((t) => t.slice(0, 30));
    }),
  status: z.enum(["active", "archived"]).default("active"),
});
export type CustomerInput = z.infer<typeof customerSchema>;

export const customerNoteSchema = z.object({
  customer_id: uuid,
  body: z.string().trim().min(1, "Escribí una nota.").max(4000),
});

// --- Products & inventory --------------------------------------------------
export const productSchema = z
  .object({
    name: z.string().trim().min(1, "Ingresá un nombre.").max(120),
    sku: optionalText(40),
    description: optionalText(1000),
    category_id: optionalUuid,
    unit: z.string().trim().min(1).max(20).default("unidad"),
    unit_cost: money,
    sale_price: money,
    min_stock: z.coerce.number().finite().min(0).max(99_999_999).default(0),
    initial_stock: z.coerce.number().finite().min(0).max(99_999_999).default(0),
    active: z
      .union([z.boolean(), z.literal("on"), z.literal("true"), z.literal("false"), z.literal("")])
      .optional()
      .transform((v) => v === true || v === "on" || v === "true" || v === undefined),
  })
  .refine((p) => p.sale_price >= 0, { path: ["sale_price"], message: "Precio inválido." });
export type ProductInput = z.infer<typeof productSchema>;

export const movementSchema = z.object({
  product_id: uuid,
  type: z.enum(["purchase", "adjustment_in", "adjustment_out", "return"]),
  quantity,
  unit_cost: z
    .union([money, z.literal(""), z.null()])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v)),
  reason: optionalText(300),
  register_expense: z
    .union([z.boolean(), z.literal("on"), z.literal("")])
    .optional()
    .transform((v) => v === true || v === "on"),
});
export type MovementInput = z.infer<typeof movementSchema>;

// --- Sales -----------------------------------------------------------------
export const saleSchema = z.object({
  customer_id: optionalUuid,
  sale_date: isoDate,
  discount: money.default(0),
  payment_method: paymentMethod,
  notes: optionalText(1000),
  items: z
    .array(
      z.object({
        product_id: uuid,
        quantity,
        unit_price: money.optional(),
      }),
    )
    .min(1, "Agregá al menos un producto.")
    .max(200, "Máximo 200 ítems por venta."),
});
export type SaleInput = z.infer<typeof saleSchema>;

// --- AI ----------------------------------------------------------------------
export const chatRequestSchema = z.object({
  conversationId: uuid.optional(),
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.literal("user"),
    parts: z
      .array(z.object({ type: z.literal("text"), text: z.string().trim().min(1).max(4000) }).loose())
      .min(1)
      .max(10),
  }),
});
