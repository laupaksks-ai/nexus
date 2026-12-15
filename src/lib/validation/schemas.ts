import { z } from "zod";

/**
 * Esquemas Zod compartidos: los usan las acciones del servidor (autoritativas)
 * y los formularios del cliente.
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

export const requiredText = (min: number, max: number, msg = "Campo obligatorio.") => z.string().trim().min(min, msg).max(max, `Máximo ${max} caracteres.`);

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

export const optionalNumber = (min: number, max: number, msg = "Valor fuera de rango.") =>
  z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => (v === "" || v === null || v === undefined ? null : Number(String(v).replace(",", "."))))
    .refine((v) => v === null || (Number.isFinite(v) && v >= min && v <= max), msg);

/** Lista separada por comas o saltos de línea (signos, etiquetas). */
export const tagList = (maxItems: number, maxLen = 80) =>
  z
    .union([z.string(), z.array(z.string()), z.null()])
    .optional()
    .transform((v) => {
      const arr = Array.isArray(v) ? v : (v ?? "").split(/[,\n]/);
      return [...new Set(arr.map((s) => s.trim().toLowerCase()).filter(Boolean))].slice(0, maxItems).map((s) => s.slice(0, maxLen));
    });

// --- Auth -------------------------------------------------------------------
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Correo electrónico inválido."));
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

// --- Negocio (tenant) y equipo -------------------------------------------------
export const AR_PROVINCES = [
  "Buenos Aires", "CABA", "Catamarca", "Chaco", "Chubut", "Córdoba", "Corrientes", "Entre Ríos", "Formosa", "Jujuy",
  "La Pampa", "La Rioja", "Mendoza", "Misiones", "Neuquén", "Río Negro", "Salta", "San Juan", "San Luis", "Santa Cruz",
  "Santa Fe", "Santiago del Estero", "Tierra del Fuego", "Tucumán",
] as const;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]{1,46}[a-z0-9])$/, "Solo minúsculas, números y guiones (3 a 48 caracteres).");

export const tenantCreateSchema = z.object({
  name: requiredText(2, 80, "Ingresá el nombre del negocio (mínimo 2 caracteres)."),
  slug: slugSchema,
  phone: optionalText(40),
  city: optionalText(80),
  province: optionalText(80),
});

export const TIMEZONES = [
  "America/Argentina/Cordoba", "America/Argentina/Buenos_Aires", "America/Argentina/Mendoza", "America/Argentina/Salta",
  "America/Argentina/Tucuman", "America/Argentina/Jujuy", "America/Argentina/Catamarca", "America/Argentina/La_Rioja",
  "America/Argentina/San_Juan", "America/Argentina/San_Luis", "America/Argentina/Rio_Gallegos", "America/Argentina/Ushuaia",
] as const;

export const tenantUpdateSchema = z.object({
  name: requiredText(2, 80, "Ingresá el nombre del negocio."),
  legal_name: optionalText(120),
  tax_id: z
    .string()
    .trim()
    .transform((v) => v.replace(/[^\d]/g, ""))
    .refine((v) => v === "" || /^\d{11}$/.test(v), "El CUIT debe tener 11 dígitos.")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  phone: optionalText(40),
  email: z
    .union([z.email("Correo electrónico inválido.").trim().toLowerCase(), z.literal(""), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  address: optionalText(200),
  city: optionalText(80),
  province: optionalText(80),
  timezone: z.enum(TIMEZONES, "Zona horaria inválida."),
  order_prefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,6}$/, "Prefijo: letras o números, hasta 6."),
  receipt_terms: optionalText(4000),
});

/** Roles que se pueden asignar desde la interfaz (el propietario se transfiere aparte). */
export const assignableRoles = ["admin", "technician", "receptionist", "accountant"] as const;
export const inviteSchema = z.object({ email: emailSchema, role: z.enum(assignableRoles, "Rol inválido.") });
export const roleChangeSchema = z.object({ userId: uuid, role: z.enum([...assignableRoles, "owner"] as const, "Rol inválido.") });

export const profileSchema = z.object({
  full_name: requiredText(2, 120, "Ingresá tu nombre."),
  phone: optionalText(40),
});

export const reasonSchema = requiredText(3, 300, "Indicá el motivo (mínimo 3 caracteres).");

/** Importe en pesos: acepta "12.500,50" o "12500.50". */
export const money = (opts: { min?: number; max?: number; optional?: boolean } = {}) =>
  z
    .union([z.number(), z.string(), z.null()])
    .optional()
    .transform((v) => {
      if (v === "" || v === null || v === undefined) return null;
      if (typeof v === "number") return v;
      const s = v.trim().replace(/\s|\$/g, "");
      // Formato es-AR: puntos de miles y coma decimal ("12.500" son doce mil quinientos)
      const normalized = s.includes(",")
        ? s.replace(/\./g, "").replace(",", ".")
        : /^-?\d{1,3}(\.\d{3})+$/.test(s)
          ? s.replace(/\./g, "")
          : s;
      return Number(normalized);
    })
    .refine((v) => v === null || (Number.isFinite(v) && v >= (opts.min ?? 0) && v <= (opts.max ?? 999_999_999)), "Importe inválido.")
    .refine((v) => opts.optional !== false || v !== null, "Ingresá un importe.")
    .transform((v) => (v === null ? null : Math.round(v * 100) / 100));

/** Importe obligatorio (tipado como número, nunca null). */
export const requiredMoney = (opts: { min?: number; max?: number } = {}) => money({ ...opts, optional: false }).pipe(z.number());
