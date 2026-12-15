import { authorizeRead, type TenantContext } from "@/lib/auth/session";
import { toCsv, type CsvValue } from "@/lib/csv";
import { zonedDateTime } from "@/lib/dates";
import { AppError } from "@/lib/errors";
import { resolvePeriod, type Period } from "@/modules/finance/period";
import { EXPENSE_CATEGORY_LABELS, SCOPE_LABELS, type ExpenseCategory, type ExpenseScope } from "@/modules/finance/schema";

export const maxDuration = 60;

const CHUNK = 1000; // máximo de filas por pedido a la API de Supabase
const MAX_ROWS = 50_000;

type Fetch = (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>;

/** Trae todas las filas en bloques (la API corta en 1000 por pedido). */
async function fetchAll<T>(fetch: Fetch): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += CHUNK) {
    const { data, error } = await fetch(from, from + CHUNK - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < CHUNK) break;
  }
  return out;
}

interface Export {
  name: string;
  headers: string[];
  rows: (ctx: TenantContext, p: Period) => Promise<CsvValue[][]>;
}

const yesNo = (v: unknown) => (v ? "Sí" : "No");

const EXPORTS: Record<string, Export> = {
  payments: {
    name: "cobros",
    headers: ["Fecha", "Importe", "Medio", "Concepto", "Cliente", "Referencia", "Anulado", "Motivo de anulación"],
    rows: async (ctx, p) => {
      type Row = {
        paid_at: string;
        amount: number;
        reference: string | null;
        voided_at: string | null;
        void_reason: string | null;
        payment_methods: { name: string } | null;
        repair_orders: { order_number: string } | null;
        sales: { number: string } | null;
        customers: { full_name: string } | null;
      };
      const rows = await fetchAll<Row>((a, b) =>
        ctx.supabase
          .from("payments")
          .select("paid_at, amount, reference, voided_at, void_reason, payment_methods(name), repair_orders(order_number), sales(number), customers(full_name)")
          .eq("tenant_id", ctx.tenant.id)
          .gte("paid_at", p.fromIso)
          .lt("paid_at", p.toIso)
          .order("paid_at")
          .range(a, b),
      );
      return rows.map((r) => [
        zonedDateTime(r.paid_at, ctx.tenant.timezone),
        r.amount,
        r.payment_methods?.name,
        r.repair_orders ? `Orden ${r.repair_orders.order_number}` : r.sales ? `Venta ${r.sales.number}` : "Cobro",
        r.customers?.full_name,
        r.reference,
        yesNo(r.voided_at),
        r.void_reason,
      ]);
    },
  },
  expenses: {
    name: "gastos",
    headers: ["Fecha", "Importe", "Categoría", "Alcance", "Descripción", "Medio", "Proveedor", "Compra", "Anulado", "Motivo de anulación"],
    rows: async (ctx, p) => {
      type Row = {
        spent_at: string;
        amount: number;
        category: ExpenseCategory;
        scope: ExpenseScope;
        description: string;
        voided_at: string | null;
        void_reason: string | null;
        payment_methods: { name: string } | null;
        suppliers: { name: string } | null;
        purchases: { number: string } | null;
      };
      const rows = await fetchAll<Row>((a, b) =>
        ctx.supabase
          .from("expenses")
          .select("spent_at, amount, category, scope, description, voided_at, void_reason, payment_methods(name), suppliers(name), purchases(number)")
          .eq("tenant_id", ctx.tenant.id)
          .gte("spent_at", p.fromIso)
          .lt("spent_at", p.toIso)
          .order("spent_at")
          .range(a, b),
      );
      return rows.map((r) => [
        zonedDateTime(r.spent_at, ctx.tenant.timezone),
        r.amount,
        EXPENSE_CATEGORY_LABELS[r.category] ?? r.category,
        SCOPE_LABELS[r.scope] ?? r.scope,
        r.description,
        r.payment_methods?.name,
        r.suppliers?.name,
        r.purchases?.number,
        yesNo(r.voided_at),
        r.void_reason,
      ]);
    },
  },
  sales: {
    name: "ventas",
    headers: ["Fecha", "Número", "Cliente", "Total", "Costo", "Margen", "Ítems", "Estado", "Motivo de anulación"],
    rows: async (ctx, p) => {
      type Row = {
        sold_at: string;
        number: string;
        total: number;
        cost_total: number;
        status: string;
        void_reason: string | null;
        customers: { full_name: string } | null;
        sale_items: { description: string; quantity: number }[];
      };
      const rows = await fetchAll<Row>((a, b) =>
        ctx.supabase
          .from("sales")
          .select("sold_at, number, total, cost_total, status, void_reason, customers(full_name), sale_items(description, quantity)")
          .eq("tenant_id", ctx.tenant.id)
          .gte("sold_at", p.fromIso)
          .lt("sold_at", p.toIso)
          .order("sold_at")
          .range(a, b),
      );
      return rows.map((r) => [
        zonedDateTime(r.sold_at, ctx.tenant.timezone),
        r.number,
        r.customers?.full_name,
        r.total,
        r.cost_total,
        r.total - r.cost_total,
        r.sale_items.map((i) => `${i.quantity} × ${i.description}`).join(" | "),
        r.status === "voided" ? "Anulada" : "Completada",
        r.void_reason,
      ]);
    },
  },
  repairs: {
    name: "reparaciones-entregadas",
    headers: ["Entregada", "Orden", "Cliente", "Equipo", "Servicio", "Importe final", "Materiales", "Margen", "Pagado", "Saldo"],
    rows: async (ctx, p) => {
      type Row = {
        delivered_at: string;
        order_number: string;
        service_type: string | null;
        final_price: number | null;
        parts_cost: number;
        amount_paid: number;
        customers: { full_name: string } | null;
        devices: { brand: string; model: string } | null;
      };
      const rows = await fetchAll<Row>((a, b) =>
        ctx.supabase
          .from("repair_orders")
          .select("delivered_at, order_number, service_type, final_price, parts_cost, amount_paid, customers(full_name), devices(brand, model)")
          .eq("tenant_id", ctx.tenant.id)
          .eq("status", "delivered")
          .gte("delivered_at", p.fromIso)
          .lt("delivered_at", p.toIso)
          .order("delivered_at")
          .range(a, b),
      );
      return rows.map((r) => {
        const total = r.final_price ?? 0;
        return [
          zonedDateTime(r.delivered_at, ctx.tenant.timezone),
          r.order_number,
          r.customers?.full_name,
          r.devices ? `${r.devices.brand} ${r.devices.model}` : "",
          r.service_type,
          total,
          r.parts_cost,
          total - r.parts_cost,
          r.amount_paid,
          Math.max(0, total - r.amount_paid),
        ];
      });
    },
  },
};

/** Exportaciones CSV de finanzas. Solo quien puede ver reportes. */
export async function GET(req: Request, { params }: RouteContext<"/finance/export/[kind]">) {
  try {
    const ctx = await authorizeRead("reports:read");
    const { kind } = await params;
    const exp = Object.hasOwn(EXPORTS, kind) ? EXPORTS[kind] : undefined;
    if (!exp) throw new AppError("Exportación inexistente.", 404);
    const sp = Object.fromEntries(new URL(req.url).searchParams);
    const period = resolvePeriod(sp, ctx.tenant.timezone);
    const csv = toCsv(exp.headers, await exp.rows(ctx, period));
    const filename = `nexus-${exp.name}-${period.from}_${period.to}.csv`;
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    const status = e instanceof AppError ? e.status : 500;
    if (status === 500) console.error("[nexus] export", e);
    return new Response(e instanceof AppError ? e.message : "No se pudo generar la exportación.", {
      status,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
