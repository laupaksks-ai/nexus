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

/** Códigos de error lanzados en SQL → mensajes para el usuario. */
const DB_MESSAGES: Record<string, string> = {
  last_owner: "La barbería debe tener al menos un dueño.",
  invitation_invalid: "La invitación no es válida, ya se usó o venció.",
  invitation_email_mismatch: "La invitación fue enviada a otro correo electrónico. Ingresá con esa cuenta.",
  already_member: "Esa persona ya forma parte del equipo.",
  role_above_own: "No podés asignar o modificar un rol igual o superior al tuyo.",
  cannot_change_self: "No podés cambiar tu propio rol.",
  slug_taken: "Ese enlace ya está en uso. Probá con otro.",
  tenant_limit: "Alcanzaste el máximo de barberías que podés crear.",
  demo_exists: "Ya tenés una barbería de demostración.",
  no_default_plan: "No hay un plan disponible. Contactá a soporte.",
  appointments_no_overlap: "El barbero ya tiene un turno en ese horario.",
  tenant_id_immutable: "Operación no permitida.",
  audit_immutable: "Los registros históricos no se pueden modificar.",
  invalid_range: "El rango de fechas no es válido (máximo un año).",
  not_authenticated: "Tu sesión expiró. Volvé a iniciar sesión.",
  forbidden: "No tenés permisos para realizar esta acción.",
};

interface PgLikeError {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}

export function dbErrorMessage(error: PgLikeError | null | undefined): string {
  if (!error) return "Ocurrió un error inesperado.";
  const msg = `${error.message ?? ""} ${error.details ?? ""}`;
  for (const [key, text] of Object.entries(DB_MESSAGES)) {
    if (msg.includes(key)) return text;
  }
  if (error.code === "23505") return "Ya existe un registro con esos datos.";
  if (error.code === "23P01") return "Ese horario se superpone con otro.";
  if (error.code === "23503") return "La referencia no es válida o el registro está relacionado con otros datos.";
  if (error.code === "23514") return "Algún valor no cumple las reglas de validación.";
  if (error.code === "22023" || msg.includes("time zone")) return "Algún valor no es válido.";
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
    console.error("[barber-os] action error", error);
    return { ok: false, error: dbErrorMessage(error as PgLikeError) };
  }
  console.error("[barber-os] unexpected error", error);
  return { ok: false, error: "Ocurrió un error inesperado." };
}
