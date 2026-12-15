import { z } from "zod";
import { ROLES } from "@/lib/auth/permissions";
import { normalizePhone } from "@/lib/phone";
import { RESERVED_SLUGS, SLUG_RE } from "@/lib/slug";

const trimmed = (max: number) => z.string().trim().max(max, `Máximo ${max} caracteres.`);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .optional()
    .transform((v) => (v ? v : undefined));

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Ingresá un correo electrónico válido.").max(160));

export const passwordSchema = z
  .string()
  .min(8, "Mínimo 8 caracteres.")
  .max(72, "Máximo 72 caracteres.")
  .regex(/[A-Za-z]/, "Incluí al menos una letra.")
  .regex(/\d/, "Incluí al menos un número.");

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Ingresá tu contraseña."),
});

export const signUpSchema = z.object({
  fullName: trimmed(120).min(2, "Ingresá tu nombre."),
  email: emailSchema,
  password: passwordSchema,
  acceptTerms: z.literal("on", { error: "Tenés que aceptar los términos y la política de privacidad." }),
});

/** Teléfono opcional → E.164 o undefined. */
export const optionalPhoneSchema = z
  .string()
  .trim()
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const p = normalizePhone(v);
    if (!p) {
      ctx.addIssue({ code: "custom", message: "Teléfono inválido. Usá código de área, sin 0 ni 15 (ej.: 11 2345 6789)." });
      return z.NEVER;
    }
    return p;
  });

export const phoneSchema = z
  .string()
  .trim()
  .min(1, "Ingresá un teléfono.")
  .transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) {
      ctx.addIssue({ code: "custom", message: "Teléfono inválido. Usá código de área, sin 0 ni 15 (ej.: 11 2345 6789)." });
      return z.NEVER;
    }
    return p;
  });

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(SLUG_RE, "Usá entre 3 y 48 letras minúsculas, números o guiones (sin empezar ni terminar en guion).")
  .refine((s) => !RESERVED_SLUGS.has(s) && !s.startsWith("demo-"), "Ese enlace está reservado. Elegí otro.");

export const TIMEZONES = [
  { value: "America/Argentina/Buenos_Aires", label: "Argentina (Buenos Aires, GMT-3)" },
  { value: "America/Argentina/Cordoba", label: "Argentina (Córdoba, GMT-3)" },
  { value: "America/Argentina/Mendoza", label: "Argentina (Mendoza, GMT-3)" },
  { value: "America/Montevideo", label: "Uruguay (GMT-3)" },
  { value: "America/Santiago", label: "Chile" },
  { value: "America/Asuncion", label: "Paraguay" },
  { value: "America/Lima", label: "Perú (GMT-5)" },
  { value: "America/Bogota", label: "Colombia (GMT-5)" },
  { value: "America/Mexico_City", label: "México (Ciudad de México)" },
] as const;

export const timezoneSchema = z.enum(TIMEZONES.map((t) => t.value) as [string, ...string[]], { error: "Elegí una zona horaria." });

export const tenantCreateSchema = z.object({
  name: trimmed(80).min(2, "Ingresá el nombre de la barbería."),
  slug: slugSchema,
  phone: optionalPhoneSchema,
  address: optionalText(200),
  city: optionalText(80),
  timezone: timezoneSchema,
  ownerIsBarber: z.preprocess((v) => v === "on" || v === true, z.boolean()),
});

export const tenantUpdateSchema = z.object({
  name: trimmed(80).min(2, "Ingresá el nombre de la barbería."),
  slug: slugSchema,
  phone: optionalPhoneSchema,
  email: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v.toLowerCase() : undefined))
    .pipe(z.email("Correo inválido.").max(160).optional()),
  address: optionalText(200),
  city: optionalText(80),
  timezone: timezoneSchema,
});

export const invitationSchema = z.object({
  email: emailSchema,
  role: z.enum(ROLES, { error: "Elegí un rol." }),
});

export const profileSchema = z.object({
  fullName: trimmed(120).min(2, "Ingresá tu nombre."),
  phone: optionalPhoneSchema,
});

export const uuidSchema = z.uuid("Identificador inválido.");

export type TenantCreateInput = z.infer<typeof tenantCreateSchema>;
export type TenantUpdateInput = z.infer<typeof tenantUpdateSchema>;
