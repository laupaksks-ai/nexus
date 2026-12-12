import { ZodError } from "zod";

export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> };

export class AppError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "No tenés permisos para realizar esta acción.") {
    super(message, 403);
  }
}

/** Known database error codes (raised in SQL) mapped to user-facing messages. */
const DB_MESSAGES: Record<string, string> = {
  last_admin: "La organización debe tener al menos un administrador.",
  invitation_invalid: "La invitación no es válida o ya venció.",
  invitation_email_mismatch: "La invitación fue enviada a otro correo electrónico.",
  record_voided: "El registro fue anulado y ya no puede modificarse.",
  treatment_requires_prescriber: "Registrá qué profesional veterinario indicó el tratamiento.",
  clinical_rule_requires_review: "Un criterio clínico solo puede activarse con la revisión de un profesional veterinario.",
  protocol_validation_complete: "Completá los datos del profesional que valida el protocolo.",
  validation_requires_admin: "Solo un administrador puede registrar la validación veterinaria.",
  protocol_not_validated: "Solo los protocolos validados por un profesional veterinario generan tareas.",
  ai_daily_limit: "Se alcanzó el límite diario de análisis de VETGUARD Intelligence para la organización.",
  demo_exists: "Ya tenés una organización de demostración.",
  org_limit: "Alcanzaste el máximo de organizaciones que podés crear.",
  animals_tag_unique: "Ya existe un animal con esa caravana / identificación en la organización.",
  animals_chip_unique: "Ya existe un animal con ese microchip en la organización.",
  animals_org_id_code_key: "Ya existe un animal con ese identificador interno.",
  org_id_immutable: "Operación no permitida.",
  forbidden: "No tenés permisos para realizar esta acción.",
  invalid_range: "El rango de fechas no es válido (máximo 10 años).",
  not_authenticated: "Tu sesión expiró. Volvé a iniciar sesión.",
};

interface PgLikeError {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}

export function dbErrorMessage(error: PgLikeError | null | undefined): string {
  if (!error) return "Ocurrió un error inesperado.";
  const msg = error.message ?? "";
  for (const [key, text] of Object.entries(DB_MESSAGES)) {
    if (msg.includes(key)) return text;
  }
  if (error.code === "23505") return "Ya existe un registro con esos datos (valor duplicado).";
  if (error.code === "23503") {
    if (msg.includes("delete")) return "No se puede eliminar porque tiene historial asociado. Para conservar la trazabilidad, dalo de baja o archivalo.";
    return "La referencia no es válida o el registro está relacionado con otros datos.";
  }
  if (error.code === "23514") return "Algún valor no cumple las reglas de validación.";
  if (error.code === "42501" || msg.includes("row-level security")) return DB_MESSAGES.forbidden;
  return "No se pudo completar la operación. Intentá nuevamente.";
}

export function zodFieldErrors(error: ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

export function fail(error: unknown): { ok: false; error: string; fieldErrors?: Record<string, string[]> } {
  if (error instanceof ZodError) {
    return { ok: false, error: "Revisá los datos ingresados.", fieldErrors: zodFieldErrors(error) };
  }
  if (error instanceof AppError) return { ok: false, error: error.message };
  if (error && typeof error === "object" && ("code" in error || "message" in error)) {
    console.error("[vetguard] action error", error);
    return { ok: false, error: dbErrorMessage(error as PgLikeError) };
  }
  console.error("[vetguard] unexpected error", error);
  return { ok: false, error: "Ocurrió un error inesperado." };
}
