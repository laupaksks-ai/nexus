/**
 * Plantillas de mensajes: variables {{nombre}} con un único render, usado por
 * el worker (mensajes reales) y por la vista previa del editor.
 * TEMPLATE_VARIABLES es el espejo de public.template_variables() en
 * supabase/migrations/20261218000007_phase4_automations.sql.
 */
import { formatMoney } from "@/lib/format";
import { STATUS_LABELS, isRepairStatus } from "@/modules/repairs/status";

export const TEMPLATE_VARIABLES = {
  cliente: "Nombre del cliente",
  negocio: "Nombre del negocio",
  telefono_negocio: "Teléfono del negocio",
  direccion_negocio: "Dirección del negocio",
  orden: "Número de orden",
  equipo: "Marca y modelo",
  estado: "Estado actual",
  presupuesto: "Presupuesto",
  total: "Importe final",
  saldo: "Saldo a pagar",
  fecha_estimada: "Entrega estimada",
  garantia_hasta: "Vencimiento de la garantía",
  enlace: "Enlace al portal del cliente",
} as const;

export type TemplateVariable = keyof typeof TEMPLATE_VARIABLES;
export type TemplateValues = Partial<Record<TemplateVariable, string>>;

const VAR_RE = /\{\{\s*([^}\s]*)\s*\}\}/g;

export function isTemplateVariable(name: string): name is TemplateVariable {
  return Object.hasOwn(TEMPLATE_VARIABLES, name);
}

/** Variables del cuerpo en orden de aparición (con repeticiones). */
export function variablesIn(body: string): string[] {
  return [...body.matchAll(VAR_RE)].map((m) => m[1]);
}

export function unknownVariables(body: string): string[] {
  return [...new Set(variablesIn(body).filter((v) => !isTemplateVariable(v)))];
}

/** Reemplaza cada variable por su valor; las que no tienen valor quedan como "—". */
export function renderTemplate(body: string, values: TemplateValues): string {
  return body.replace(VAR_RE, (_, name: string) => (isTemplateVariable(name) ? values[name] || "—" : "—")).trim();
}

/**
 * Parámetros {{1}}, {{2}}… para una plantilla aprobada de Meta: las variables
 * del cuerpo en orden de aparición. Meta rechaza parámetros vacíos o con saltos
 * de línea, por eso se normalizan.
 */
export function templateParams(body: string, values: TemplateValues): string[] {
  return variablesIn(body).map((name) => {
    const v = isTemplateVariable(name) ? values[name] : undefined;
    return (v || "—").replace(/\s*\n\s*/g, " ").slice(0, 1000);
  });
}

/** Datos que entrega public.automation_job_context() (lo necesario para el render). */
export interface MessageContext {
  tenant: { name: string; phone: string | null; address: string | null; timezone: string; currency: string };
  customer: { name: string };
  order: {
    number: string;
    status: string;
    device: string;
    quoted_price: number | string | null;
    final_price: number | string | null;
    amount_paid: number | string;
    estimated_delivery_at: string | null;
  } | null;
  warranty_ends_at: string | null;
}

function dateIn(iso: string | null, timeZone: string): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return new Intl.DateTimeFormat("es-AR", { timeZone, day: "numeric", month: "long", year: "numeric" }).format(d);
}

/** Primer nombre: más cercano y evita exponer el apellido en notificaciones. */
export function firstName(full: string): string {
  return full.trim().split(/\s+/)[0] ?? "";
}

export function buildTemplateValues(ctx: MessageContext, portalUrl?: string | null): TemplateValues {
  const o = ctx.order;
  const tz = ctx.tenant.timezone;
  const money = (v: number | string | null | undefined) => (v === null || v === undefined ? undefined : formatMoney(v, ctx.tenant.currency));
  const balance = o && o.final_price !== null ? Math.max(Number(o.final_price) - Number(o.amount_paid), 0) : null;
  return {
    cliente: firstName(ctx.customer.name),
    negocio: ctx.tenant.name,
    telefono_negocio: ctx.tenant.phone ?? undefined,
    direccion_negocio: ctx.tenant.address || undefined,
    orden: o?.number,
    equipo: o?.device,
    estado: o ? (isRepairStatus(o.status) ? STATUS_LABELS[o.status] : o.status) : undefined,
    presupuesto: money(o?.quoted_price),
    total: money(o?.final_price),
    saldo: balance === null ? undefined : money(balance),
    fecha_estimada: dateIn(o?.estimated_delivery_at ?? null, tz),
    garantia_hasta: dateIn(ctx.warranty_ends_at, tz),
    enlace: portalUrl ?? undefined,
  };
}

/** Valores de ejemplo para la vista previa del editor (se muestran rotulados como ejemplo). */
export function sampleValues(businessName: string): TemplateValues {
  return {
    cliente: "Juana",
    negocio: businessName,
    telefono_negocio: "351 555-0000",
    direccion_negocio: "Av. Colón 1234, Córdoba",
    orden: "OT-000123",
    equipo: "Samsung A52",
    estado: "Listo para retirar",
    presupuesto: formatMoney(45000),
    total: formatMoney(45000),
    saldo: formatMoney(15000),
    fecha_estimada: "20 de diciembre de 2026",
    garantia_hasta: "20 de marzo de 2027",
    enlace: "https://…/portal/…",
  };
}

export function bodyUsesPortalLink(body: string): boolean {
  return variablesIn(body).includes("enlace");
}
