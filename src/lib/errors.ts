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

/** Códigos de error que lanza la base (RAISE) → mensajes para el usuario. */
const DB_MESSAGES: Record<string, string> = {
  last_admin: "El comercio debe tener al menos un administrador activo.",
  invitation_invalid: "La invitación no es válida o ya venció.",
  invitation_email_mismatch: "La invitación fue enviada a otro correo electrónico.",
  org_limit: "Alcanzaste el máximo de comercios que podés crear.",
  org_id_immutable: "Operación no permitida.",
  cross_org_reference: "La referencia no pertenece a este comercio.",
  immutable_record: "Este registro no se puede modificar: las correcciones se registran como movimientos nuevos.",
  insufficient_stock: "No hay stock suficiente",
  invalid_quantity: "La cantidad no es válida.",
  invalid_price: "El precio no es válido.",
  invalid_amount: "El importe no es válido.",
  invalid_discount: "El descuento no es válido.",
  invalid_date: "La fecha no es válida.",
  invalid_category: "La categoría no corresponde al tipo de movimiento.",
  invalid_movement_type: "Tipo de movimiento no válido.",
  invalid_payment_method: "El medio de pago no es válido para esta operación.",
  invalid_status: "La operación no es posible en el estado actual.",
  reason_required: "Indicá el motivo (mínimo 3 caracteres).",
  product_not_found: "El producto no existe o está inactivo.",
  customer_not_found: "El cliente no existe o está inactivo.",
  supplier_not_found: "El proveedor no existe.",
  register_not_found: "La caja no existe o está inactiva.",
  not_found: "El registro no existe.",
  empty_sale: "Agregá al menos un producto.",
  empty_purchase: "Agregá al menos un producto a la compra.",
  too_many_items: "La venta tiene demasiados ítems.",
  payment_required: "Indicá el medio de pago.",
  insufficient_payment: "El pago no cubre el total.",
  overpayment_non_cash: "Solo el efectivo admite vuelto: el pago con otros medios no puede superar el total.",
  customer_required: "Para vender fiado elegí un cliente.",
  credit_limit_exceeded: "La venta supera el límite de fiado del cliente.",
  payment_exceeds_debt: "El pago supera la deuda pendiente.",
  client_uuid_required: "Falta el identificador de la operación.",
  cash_closed: "La caja está cerrada. Abrila para registrar la operación.",
  cash_already_open: "Esta caja ya está abierta.",
  cash_session_required: "Hay varias cajas abiertas: elegí en cuál registrar la operación.",
  cash_session_closed: "La caja de ese movimiento ya se cerró.",
  insufficient_cash: "No hay suficiente efectivo en la caja para esa operación.",
  difference_requires_note: "Hay diferencia en el arqueo: dejá una observación para cerrar la caja.",
  already_cancelled: "La venta ya estaba anulada.",
  already_voided: "El movimiento ya estaba anulado.",
  void_from_source: "Este movimiento se anula desde su origen (venta, compra o cobro).",
  forbidden: "No tenés permisos para realizar esta acción.",
  invalid_range: "El rango de fechas no es válido.",
  not_authenticated: "Tu sesión expiró. Volvé a iniciar sesión.",
  products_org_barcode_unique: "Ya existe un producto con ese código de barras.",
  products_org_id_code_key: "Ya existe un producto con ese código interno.",
  categories_org_name_unique: "Ya existe una categoría con ese nombre.",
  suppliers_org_name_unique: "Ya existe un proveedor con ese nombre.",
  payment_methods_org_name_unique: "Ya existe un medio de pago con ese nombre.",
  payment_methods_one_account: "Ya existe un medio de pago de fiado.",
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
  // "insufficient_stock: <producto>" → incluye el nombre del producto
  const stock = /insufficient_stock: (.+)$/.exec(msg);
  if (stock) return `No hay stock suficiente de ${stock[1]}.`;
  const lookup = `${msg} ${error.details ?? ""}`;
  for (const [key, text] of Object.entries(DB_MESSAGES)) {
    if (lookup.includes(key)) return text;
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
    console.error("[kiosko-nexus] action error", error);
    return { ok: false, error: dbErrorMessage(error as PgLikeError) };
  }
  console.error("[kiosko-nexus] unexpected error", error);
  return { ok: false, error: "Ocurrió un error inesperado." };
}
