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
  plan_limit_records: "Alcanzaste el límite de registros de tu plan. Mejorá el plan para seguir cargando datos.",
  plan_limit_users: "Tu plan no permite más usuarios. Mejorá el plan para invitar a más personas.",
  plan_limit_organizations: "Tu plan no permite crear más empresas.",
  plan_limit_ai_requests: "Alcanzaste el límite mensual de consultas a NEXUS AI de tu plan.",
  plan_limit_reports: "Alcanzaste el límite mensual de informes de tu plan.",
  insufficient_stock: "Stock insuficiente para registrar la salida.",
  stock_direct_update: "El stock solo se modifica registrando movimientos de inventario.",
  transaction_linked_to_sale: "Este ingreso proviene de una venta. Anulá la venta para modificarlo.",
  last_owner: "La empresa debe tener al menos un propietario.",
  invitation_invalid: "La invitación no es válida o ya venció.",
  invitation_email_mismatch: "La invitación fue enviada a otro correo electrónico.",
  sale_without_items: "La venta debe tener al menos un producto.",
  product_not_found: "Uno de los productos no existe o está inactivo.",
  sale_already_voided: "La venta ya fue anulada.",
  org_id_immutable: "Operación no permitida.",
  forbidden: "No tenés permisos para realizar esta acción.",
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
  if (error.code === "23503") return "El registro está relacionado con otros datos o la referencia no es válida.";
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
    console.error("[nexus] action error", error);
    return { ok: false, error: dbErrorMessage(error as PgLikeError) };
  }
  console.error("[nexus] unexpected error", error);
  return { ok: false, error: "Ocurrió un error inesperado." };
}
