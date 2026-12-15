import { z } from "zod";
import { checkbox, optionalText, optionalUuid, requiredText, tagList } from "@/lib/validation/schemas";

export const SEGMENTS = ["regular", "frequent", "vip", "business", "problematic"] as const;
export type Segment = (typeof SEGMENTS)[number];
export const SEGMENT_LABELS: Record<Segment, string> = {
  regular: "Regular",
  frequent: "Frecuente",
  vip: "VIP",
  business: "Empresa",
  problematic: "Problemático",
};

export const CONTACT_PREFERENCES = ["whatsapp", "phone", "email", "none"] as const;
export type ContactPreference = (typeof CONTACT_PREFERENCES)[number];
export const CONTACT_LABELS: Record<ContactPreference, string> = {
  whatsapp: "WhatsApp",
  phone: "Llamada",
  email: "Correo",
  none: "No contactar",
};

const optionalEmail = z
  .union([z.string().trim().toLowerCase().pipe(z.email("Correo electrónico inválido.")), z.literal(""), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

export const customerSchema = z.object({
  full_name: requiredText(2, 120, "Ingresá el nombre del cliente."),
  phone: optionalText(40).refine((v) => v === null || /\d{6,}/.test(v.replace(/\D/g, "")), "Teléfono inválido."),
  email: optionalEmail,
  document_id: optionalText(20),
  notes: optionalText(2000),
  tags: tagList(10, 30),
  segment: z.enum(SEGMENTS, "Segmento inválido.").default("regular"),
  contact_preference: z.enum(CONTACT_PREFERENCES, "Preferencia inválida.").default("whatsapp"),
  marketing_consent: checkbox,
  referred_by: optionalUuid,
});
export type CustomerInput = z.infer<typeof customerSchema>;

/** IMEI: 14 a 16 dígitos (se aceptan guiones y espacios al tipearlo). */
export const imeiSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => v === "" || /^\d{14,16}$/.test(v), "El IMEI tiene 14 a 16 dígitos.")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional()
  .transform((v) => v ?? null);

export const deviceSchema = z.object({
  brand: requiredText(1, 60, "Ingresá la marca."),
  model: requiredText(1, 80, "Ingresá el modelo."),
  color: optionalText(40),
  imei: imeiSchema,
  serial_number: optionalText(60),
  notes: optionalText(1000),
});
export type DeviceInput = z.infer<typeof deviceSchema>;

/** Muestra solo los últimos 4 dígitos del IMEI (dato sensible). */
export function maskImei(imei: string | null | undefined): string {
  if (!imei) return "—";
  return `•••• ${imei.slice(-4)}`;
}
