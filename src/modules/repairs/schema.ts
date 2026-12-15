import { z } from "zod";
import { checkbox, money, optionalDate, optionalText, optionalUuid, reasonSchema, requiredText, uuid } from "@/lib/validation/schemas";
import { deviceSchema } from "@/modules/customers/schema";

/** Recepción de un equipo. El cliente ya existe (se crea antes desde el formulario si es nuevo). */
export const newRepairSchema = z
  .object({
    customer_id: uuid,
    device_id: optionalUuid,
    device: deviceSchema.partial().optional(),
    reported_issue: requiredText(2, 2000, "Describí la falla que informa el cliente."),
    intake_condition: optionalText(2000),
    accessories: optionalText(300),
    service_type: optionalText(80),
    quoted_price: money(),
    estimated_delivery_at: optionalDate,
    technician_id: optionalUuid,
    warranty_policy_id: optionalUuid,
    notes: optionalText(4000),
    customer_accepted: checkbox,
    contact_phone: optionalText(40),
  })
  .superRefine((v, ctx) => {
    if (!v.device_id && (!v.device?.brand || !v.device?.model)) {
      ctx.addIssue({ code: "custom", path: ["device.brand"], message: "Elegí un equipo del cliente o cargá marca y modelo." });
    }
  });
export type NewRepairInput = z.infer<typeof newRepairSchema>;

export const repairUpdateSchema = z.object({
  contact_phone: optionalText(40),
  intake_condition: optionalText(2000),
  accessories: optionalText(300),
  reported_issue: requiredText(2, 2000, "Describí la falla."),
  diagnosis: optionalText(4000),
  work_performed: optionalText(4000),
  service_type: optionalText(80),
  labor_cost: money().transform((v) => v ?? 0),
  quoted_price: money(),
  final_price: money(),
  technician_id: optionalUuid,
  estimated_delivery_at: optionalDate,
  warranty_policy_id: optionalUuid,
  notes: optionalText(4000),
});
export type RepairUpdateInput = z.infer<typeof repairUpdateSchema>;

export const partSchema = z
  .object({
    product_id: optionalUuid,
    description: optionalText(160),
    quantity: z.coerce.number({ message: "Cantidad inválida." }).positive("La cantidad debe ser mayor a 0.").max(1000, "Cantidad inválida."),
    unit_price: money(),
    unit_cost: money(),
  })
  .superRefine((v, ctx) => {
    if (!v.product_id && !v.description) ctx.addIssue({ code: "custom", path: ["description"], message: "Elegí un producto del inventario o describí el repuesto." });
  });

export const paymentSchema = z.object({
  amount: money({ min: 0.01, optional: false }),
  method_id: uuid,
  reference: optionalText(80),
  notes: optionalText(500),
  idempotency_key: z.string().regex(/^[0-9a-f-]{36}$/, "Clave inválida."),
});

export const cancelSchema = z.object({ reason: reasonSchema, restock: checkbox });
export const statusChangeSchema = z.object({
  status: z.string(),
  note: optionalText(500),
  allow_debt: checkbox,
});

export const PHOTO_KINDS = ["intake", "diagnosis", "delivery", "other"] as const;
export const PHOTO_KIND_LABELS: Record<(typeof PHOTO_KINDS)[number], string> = {
  intake: "Recepción",
  diagnosis: "Diagnóstico",
  delivery: "Entrega",
  other: "Otra",
};
/** Después de comprimir en el navegador; el cuerpo de la acción admite 4 MB. */
export const MAX_PHOTO_BYTES = 3.5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
