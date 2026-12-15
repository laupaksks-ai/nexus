import { z } from "zod";
import { isRepairStatus, type RepairStatus } from "@/modules/repairs/status";
import { checkbox, optionalText, requiredText, uuid } from "@/lib/validation/schemas";
import { unknownVariables } from "./template";

export const RULE_EVENTS = ["repair_status_changed", "repair_ready_reminder", "warranty_expiring"] as const;
export type RuleEvent = (typeof RULE_EVENTS)[number];

export const EVENT_LABELS: Record<RuleEvent | "manual", string> = {
  repair_status_changed: "Cambio de estado de la orden",
  repair_ready_reminder: "Equipo listo sin retirar",
  warranty_expiring: "Garantía por vencer",
  manual: "Envío manual",
};

export const JOB_STATUSES = ["pending", "processing", "sent", "failed", "skipped", "canceled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  pending: "En cola",
  processing: "Enviando",
  sent: "Enviado",
  failed: "Falló",
  skipped: "Omitido",
  canceled: "Cancelado",
};
export const JOB_STATUS_TONES: Record<JobStatus, "default" | "secondary" | "warning" | "success" | "destructive" | "outline"> = {
  pending: "secondary",
  processing: "warning",
  sent: "success",
  failed: "destructive",
  skipped: "outline",
  canceled: "outline",
};

export const DELIVERY_LABELS: Record<string, string> = { sent: "Enviado", delivered: "Entregado", read: "Leído", failed: "No entregado" };

const body = requiredText(2, 1024, "Escribí el mensaje.").superRefine((v, ctx) => {
  const bad = unknownVariables(v);
  if (bad.length) ctx.addIssue({ code: "custom", message: `Variables desconocidas: ${bad.map((b) => `{{${b}}}`).join(", ")}.` });
});

export const templateSchema = z.object({
  name: requiredText(2, 80, "Poné un nombre."),
  body,
  wa_template_name: optionalText(512).refine((v) => v === null || /^[a-z0-9_]+$/.test(v), "Solo minúsculas, números y guiones bajos (como en Meta)."),
  wa_language: z
    .string()
    .trim()
    .regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "Código de idioma inválido (ej.: es_AR).")
    .default("es_AR"),
  active: checkbox,
});

const intIn = (min: number, max: number, msg: string) =>
  z.coerce.number({ error: msg }).int(msg).min(min, msg).max(max, msg);

export const ruleSchema = z
  .object({
    name: requiredText(2, 80, "Poné un nombre."),
    event: z.enum(RULE_EVENTS, { error: "Elegí un evento." }),
    status_filter: z.union([z.literal(""), z.custom<RepairStatus>((v) => isRepairStatus(v), "Estado inválido.")]).optional(),
    days: z.union([z.string(), z.number()]).optional(),
    delay_minutes: intIn(0, 10080, "Entre 0 y 10080 minutos (7 días).").default(0),
    template_id: uuid,
    enabled: checkbox,
  })
  .transform((v, ctx) => {
    if (v.event === "repair_status_changed") {
      if (!v.status_filter) ctx.addIssue({ code: "custom", path: ["status_filter"], message: "Elegí el estado." });
      return { ...v, status_filter: v.status_filter || null, days: null };
    }
    const days = Number(v.days);
    if (!Number.isInteger(days) || days < 1 || days > 365) ctx.addIssue({ code: "custom", path: ["days"], message: "Entre 1 y 365 días." });
    return { ...v, status_filter: null, days };
  });

export const whatsappSchema = z.object({
  phone_number_id: z.string().trim().regex(/^[0-9]{5,30}$/, "Es un número largo que figura en Meta → WhatsApp → Configuración de la API."),
  business_account_id: optionalText(30).refine((v) => v === null || /^[0-9]{5,30}$/.test(v), "Solo números."),
  access_token: z.string().trim().min(20, "Pegá el token de acceso permanente.").max(2000),
});

export const portalLinkSchema = z.object({ days: intIn(1, 180, "Entre 1 y 180 días.").default(30) });
