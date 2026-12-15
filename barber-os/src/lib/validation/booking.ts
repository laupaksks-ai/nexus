import { z } from "zod";
import { isDateString } from "@/lib/dates";
import { emailSchema, optionalPhoneSchema, phoneSchema } from "@/lib/validation/schemas";

const text = (min: number, max: number, label: string) =>
  z.string().trim().min(min, `Ingresá ${label}.`).max(max, `Máximo ${max} caracteres.`);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres.`)
    .optional()
    .transform((v) => (v ? v : null));
const checkbox = z
  .union([z.literal("on"), z.literal("true"), z.literal("false"), z.literal("")])
  .optional()
  .transform((v) => v === "on" || v === "true");
const money = (label: string) =>
  z.coerce.number({ error: `Ingresá ${label}.` }).min(0, "No puede ser negativo.").max(99_999_999, "Monto demasiado alto.");
const int = (min: number, max: number, label: string) =>
  z.coerce.number({ error: `Ingresá ${label}.` }).int("Usá un número entero.").min(min, `Mínimo ${min}.`).max(max, `Máximo ${max}.`);

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida (HH:MM).");
export const dateSchema = z.string().refine(isDateString, "Fecha inválida.");
const optionalUuid = z
  .union([z.uuid(), z.literal("")])
  .optional()
  .transform((v) => (v ? v : null));

export const serviceSchema = z
  .object({
    name: text(2, 80, "el nombre"),
    description: optionalText(500),
    duration_min: int(5, 480, "la duración"),
    buffer_min: int(0, 120, "el margen"),
    price: money("el precio"),
    deposit_amount: money("la seña").default(0),
    active: checkbox,
  })
  .refine((s) => s.deposit_amount <= s.price, { path: ["deposit_amount"], message: "La seña no puede superar el precio." });

export const COLORS = ["#a1a1aa", "#e4e4e7", "#60a5fa", "#34d399", "#fbbf24", "#f87171", "#c084fc", "#f472b6", "#2dd4bf", "#fb923c"] as const;

export const employeeSchema = z.object({
  display_name: text(2, 80, "el nombre"),
  phone: optionalPhoneSchema.transform((v) => v ?? null),
  email: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined)
    .pipe(emailSchema.optional())
    .transform((v) => v ?? null),
  bio: optionalText(500),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color inválido."),
  commission_rate: z.coerce.number({ error: "Ingresá la comisión." }).min(0, "Mínimo 0 %.").max(100, "Máximo 100 %."),
  user_id: optionalUuid,
  active: checkbox,
});

/** Un tramo horario semanal (horario de trabajo o descanso). */
export const weeklyBlockSchema = z
  .object({ weekday: z.coerce.number().int().min(0).max(6), start_time: timeSchema, end_time: timeSchema })
  .refine((b) => b.end_time > b.start_time, { path: ["end_time"], message: "El fin debe ser posterior al inicio." });

export const weeklyScheduleSchema = z.object({
  hours: z.array(weeklyBlockSchema).max(28),
  breaks: z.array(weeklyBlockSchema.and(z.object({ label: optionalText(60) }))).max(28),
});

export const TIME_OFF_KINDS = { vacation: "Vacaciones", block: "Ausencia", holiday: "Feriado", closure: "Cierre" } as const;

export const timeOffSchema = z
  .object({
    employee_id: optionalUuid,
    kind: z.enum(["holiday", "closure", "vacation", "block"]),
    from_date: dateSchema,
    from_time: timeSchema.default("00:00"),
    to_date: dateSchema,
    to_time: timeSchema.default("23:59"),
    reason: optionalText(200),
  })
  .refine((t) => `${t.to_date}T${t.to_time}` > `${t.from_date}T${t.from_time}`, { path: ["to_date"], message: "El fin debe ser posterior al inicio." });

export const bookingSettingsSchema = z.object({
  slot_step_min: z.coerce.number().refine((v) => [5, 10, 15, 20, 30, 45, 60].includes(v), "Intervalo inválido."),
  min_notice_min: int(0, 10080, "la anticipación"),
  max_days_ahead: int(1, 180, "los días"),
  cancel_notice_min: int(0, 10080, "la anticipación"),
  max_active_per_phone: int(1, 20, "el máximo"),
  vip_min_visits: int(2, 500, "las visitas"),
  auto_confirm: checkbox,
});
export type BookingSettings = z.infer<typeof bookingSettingsSchema>;

export const BOOKING_DEFAULTS: BookingSettings = {
  slot_step_min: 15,
  min_notice_min: 60,
  max_days_ahead: 30,
  cancel_notice_min: 120,
  max_active_per_phone: 3,
  vip_min_visits: 10,
  auto_confirm: true,
};

/** Ajustes guardados con valores por defecto (mismos límites que la base). */
export function readBookingSettings(raw: unknown): BookingSettings {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...BOOKING_DEFAULTS };
  for (const key of Object.keys(BOOKING_DEFAULTS) as (keyof BookingSettings)[]) {
    const v = src[key];
    if (key === "auto_confirm") {
      if (typeof v === "boolean") out.auto_confirm = v;
    } else if (typeof v === "number" && Number.isFinite(v)) {
      out[key] = v;
    }
  }
  return out;
}

export const appointmentCreateSchema = z
  .object({
    customer_id: optionalUuid,
    customer_name: optionalText(120),
    customer_phone: optionalPhoneSchema.transform((v) => v ?? null),
    service_id: z.uuid("Elegí un servicio."),
    employee_id: z.uuid("Elegí un barbero."),
    date: dateSchema,
    time: timeSchema,
    notes: optionalText(1000),
    source: z.enum(["staff", "walk_in", "whatsapp"]).default("staff"),
  })
  .refine((a) => a.customer_id || (a.customer_name && a.customer_name.length >= 2 && a.customer_phone), {
    path: ["customer_name"],
    message: "Elegí un cliente o cargá nombre y teléfono.",
  });

export const rescheduleSchema = z.object({ date: dateSchema, time: timeSchema, employee_id: z.uuid("Elegí un barbero.") });

export const cancelSchema = z.object({ reason: optionalText(300) });

export const PAYMENT_METHODS = {
  cash: "Efectivo",
  debit_card: "Débito",
  credit_card: "Crédito",
  bank_transfer: "Transferencia",
  mercado_pago: "Mercado Pago (registrado a mano)",
  other: "Otro",
} as const;

export const quickPaymentSchema = z.object({
  method: z.enum(Object.keys(PAYMENT_METHODS) as [keyof typeof PAYMENT_METHODS, ...(keyof typeof PAYMENT_METHODS)[]], { error: "Elegí un medio de pago." }),
  amount: z.coerce.number({ error: "Ingresá el monto." }).positive("El monto debe ser mayor a cero.").max(99_999_999, "Monto demasiado alto."),
  tip: z.coerce.number().min(0, "No puede ser negativa.").max(99_999_999).default(0),
  note: optionalText(300),
});

export const customerSchema = z.object({
  full_name: text(2, 120, "el nombre"),
  phone: phoneSchema,
  email: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined)
    .pipe(emailSchema.optional())
    .transform((v) => v ?? null),
  birthday: z
    .union([dateSchema, z.literal("")])
    .optional()
    .transform((v) => v || null),
  notes: optionalText(2000),
  preferences: optionalText(1000),
  preferred_employee_id: optionalUuid,
  marketing_consent: checkbox,
});

/** Reserva pública: datos que carga el cliente final. */
export const publicBookingSchema = z.object({
  service_id: z.uuid("Elegí un servicio."),
  employee_id: optionalUuid,
  starts_at: z.iso.datetime({ offset: true, error: "Elegí un horario." }),
  name: text(2, 120, "tu nombre"),
  phone: phoneSchema,
  email: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined)
    .pipe(emailSchema.optional())
    .transform((v) => v ?? null),
  notes: optionalText(500),
  marketing_consent: checkbox,
  accept_privacy: z.literal("on", { error: "Tenés que aceptar la política de privacidad." }),
});

export const tokenSchema = z.string().regex(/^[a-f0-9]{48}$/, "Enlace inválido.");

export const waitlistSchema = z.object({
  service_id: z.uuid("Elegí un servicio."),
  employee_id: optionalUuid,
  date: dateSchema,
  name: text(2, 120, "tu nombre"),
  phone: phoneSchema,
});
