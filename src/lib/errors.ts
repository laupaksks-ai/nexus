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

export class SubscriptionInactiveError extends AppError {
  constructor(
    message = "Tu prueba gratuita o suscripción no está vigente: podés consultar y exportar tus datos, pero no registrar cambios. Revisá el plan en Configuración → Suscripción.",
  ) {
    super(message, 402);
  }
}

/**
 * Errores conocidos que la base de datos lanza con `raise exception '<clave>'`
 * (ver supabase/migrations), traducidos a mensajes para el usuario.
 */
const DB_MESSAGES: Record<string, string> = {
  not_authenticated: "Tu sesión expiró. Volvé a iniciar sesión.",
  subscription_inactive: "Tu prueba gratuita o suscripción no está vigente: podés consultar tus datos, pero no registrar cambios.",
  forbidden_rank: "No podés asignar ni modificar un rol con más privilegios que el tuyo.",
  forbidden: "No tenés permisos para realizar esta acción.",
  last_owner: "El negocio debe tener al menos un propietario activo.",
  invalid_role: "El rol elegido no es válido.",
  member_immutable: "Operación no permitida.",
  tenant_limit: "Alcanzaste el máximo de negocios que podés crear.",
  tenant_immutable: "Operación no permitida.",
  invitation_invalid: "La invitación no es válida, ya fue usada o venció.",
  invitation_email_mismatch: "La invitación fue enviada a otro correo electrónico.",
  plan_limit_users: "Tu plan no admite más usuarios. Cambiá de plan para sumar empleados.",
  plan_limit_repairs: "Alcanzaste el límite mensual de reparaciones de tu plan.",
  invalid_reference: "Alguno de los datos seleccionados no es válido o no pertenece a tu negocio.",
  insufficient_stock: "No hay stock suficiente de ese producto.",
  invalid_quantity: "La cantidad o el importe no son válidos.",
  reason_required: "Indicá el motivo (mínimo 3 caracteres).",
  description_required: "Ingresá una descripción.",
  repair_locked: "La orden está cerrada (entregada o cancelada) y ya no admite cambios.",
  already_reverted: "Ese repuesto ya fue quitado de la orden.",
  invalid_transition: "Ese cambio de estado no está permitido.",
  use_cancel: "Para cancelar una orden usá la opción Cancelar.",
  quote_required: "Cargá el presupuesto antes de enviarlo o pedir aprobación.",
  final_price_required: "Cargá el importe final antes de entregar el equipo.",
  delivery_requires_payment: "La orden tiene saldo pendiente. Registrá el pago o pedí autorización para entregar con deuda.",
  debt_not_authorized: "Solo un propietario o administrador puede autorizar la entrega con saldo pendiente.",
  repair_has_payments: "La orden tiene pagos registrados: anulalos antes de eliminarla, o cancelala.",
  repair_has_parts: "La orden tiene repuestos de inventario: quitálos antes de eliminarla, o cancelala.",
  repair_canceled: "La orden está cancelada.",
  invalid_amount: "El importe no es válido.",
  payment_exceeds_balance: "El pago supera el saldo pendiente de la orden.",
  record_voided: "El registro ya fue anulado.",
  void_sale_instead: "Ese pago pertenece a una venta: anulá la venta.",
  cash_register_closed: "La caja de ese movimiento ya está cerrada.",
  cash_register_already_open: "Ya hay una caja abierta.",
  items_required: "Agregá al menos un ítem.",
  invalid_date: "La fecha no puede ser futura.",
  void_purchase_instead: "Ese gasto pertenece a una compra: anulá la compra desde Compras.",
  payment_methods_tenant_id_name_key: "Ya existe un medio de pago con ese nombre.",
  warranty_not_active: "La garantía está vencida o anulada.",
  invalid_range: "El rango de fechas no es válido.",
  not_found: "El registro no existe o no tenés acceso.",
  products_sku_idx: "Ya existe un producto con ese SKU.",
  categories_tenant_id_name_key: "Ya existe una categoría con ese nombre.",
  suppliers_tenant_id_name_key: "Ya existe un proveedor con ese nombre.",
  tenants_slug_key: "Ese identificador ya está en uso.",
  repair_photos_path_scope: "El archivo no corresponde a esta orden.",
  warranty_policies_tenant_id_name_key: "Ya existe una política de garantía con ese nombre.",
  customers_not_self_referred: "Un cliente no puede referirse a sí mismo.",
  template_unknown_variable: "La plantilla usa una variable que no existe. Usá solo las de la lista.",
  template_key_immutable: "Operación no permitida.",
  rule_key_immutable: "Operación no permitida.",
  system_rule: "Las reglas incluidas no se borran: desactivala si no la usás.",
  message_templates_tenant_id_name_key: "Ya existe una plantilla con ese nombre.",
  whatsapp_not_connected: "WhatsApp no está conectado. Configuralo en Configuración → WhatsApp.",
  customer_not_reachable: "El cliente no tiene un celular válido o pidió no recibir mensajes.",
  job_not_retryable: "Ese envío no se puede reintentar.",
  job_not_pending: "Ese envío ya no está pendiente.",
  invalid_days: "La vigencia debe ser de 1 a 180 días.",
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
  // `raise exception 'clave'` llega como mensaje exacto; las restricciones únicas, dentro del texto.
  if (Object.hasOwn(DB_MESSAGES, msg)) return DB_MESSAGES[msg]!;
  for (const [key, text] of Object.entries(DB_MESSAGES)) {
    if (msg.includes(key)) return text;
  }
  if (error.code === "23505") return "Ya existe un registro con esos datos (valor duplicado).";
  if (error.code === "P0001") return "No se pudo completar la operación.";
  if (error.code === "23503") {
    if (msg.includes("delete")) return "No se puede eliminar porque tiene historial asociado. Para conservar la trazabilidad, archivalo.";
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
    console.error("[nexus] action error", error);
    return { ok: false, error: dbErrorMessage(error as PgLikeError) };
  }
  console.error("[nexus] unexpected error", error);
  return { ok: false, error: "Ocurrió un error inesperado." };
}
