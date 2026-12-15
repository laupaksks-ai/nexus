import { z } from "zod";
import { checkbox, optionalText, optionalUuid, requiredText } from "@/lib/validation/schemas";

export const claimSchema = z.object({ description: requiredText(3, 2000, "Describí el reclamo del cliente.") });
export const claimResolutionSchema = z.object({
  status: z.enum(["resolved", "rejected"], "Elegí cómo se cierra el reclamo."),
  resolution: requiredText(3, 2000, "Explicá la resolución."),
  new_repair_order_id: optionalUuid,
});
export const policySchema = z.object({
  name: requiredText(2, 80, "Ingresá un nombre."),
  service_type: optionalText(80),
  days: z.coerce.number({ message: "Días inválidos." }).int("Días inválidos.").min(0, "Mínimo 0.").max(1095, "Máximo 3 años."),
  conditions: optionalText(4000),
  is_active: checkbox,
});

export const CLAIM_STATUS_LABELS = { open: "Abierto", resolved: "Resuelto", rejected: "Rechazado" } as const;
