import { NextResponse, type NextRequest } from "next/server";
import { customerInsights, SEGMENT_LABELS } from "@/lib/analytics/customers";
import { addDays, daysBetween } from "@/lib/analytics/dates";
import { listMargin, productPerformance } from "@/lib/analytics/products";
import { authorize } from "@/lib/auth/session";
import { toCsv, type CsvValue } from "@/lib/csv";
import { dbErrorMessage, ForbiddenError } from "@/lib/errors";
import { MOVEMENT_LABELS, PAYMENT_METHOD_LABELS } from "@/lib/format";
import { transactionFiltersSchema } from "@/lib/validation/schemas";
import { loadDataset } from "@/server/dataset";

/**
 * CSV exports. Every request: server-side authorization (reports:export),
 * plan quota (consume_quota 'reports'), RLS-scoped queries + explicit org_id
 * filter, audit log entry. Formula-injection safe (see lib/csv).
 */
const KINDS = ["transactions", "sales", "customers", "inventory", "products", "movements"] as const;
type Kind = (typeof KINDS)[number];
const PAGE = 1000;
const MAX = 50_000;

function text(status: number, msg: string) {
  return new NextResponse(msg, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export async function GET(req: NextRequest, { params }: RouteContext<"/api/reports/[kind]">) {
  const { kind } = await params;
  if (!KINDS.includes(kind as Kind)) return text(404, "Informe inexistente.");

  let ctx;
  try {
    ctx = await authorize("reports:export");
  } catch (e) {
    return text(e instanceof ForbiddenError ? 403 : 401, e instanceof ForbiddenError ? e.message : "No autorizado.");
  }

  const f = transactionFiltersSchema.parse(Object.fromEntries(req.nextUrl.searchParams));
  const { from, to } = f;
  const within = (d: string) => (!from || d >= from) && (!to || d <= to);

  const { error: quotaError } = await ctx.supabase.rpc("consume_quota", { p_org: ctx.org.id, p_metric: "reports" });
  if (quotaError) return text(429, dbErrorMessage(quotaError));

  const { supabase, org } = ctx;
  const ds = await loadDataset(ctx);
  const catName = new Map(ds.categories.map((c) => [c.id, c.name]));
  const custName = new Map(ds.customers.map((c) => [c.id, c.name]));
  const prodName = new Map(ds.products.map((p) => [p.id, p.name]));

  let headers: string[] = [];
  const rows: CsvValue[][] = [];

  try {
    switch (kind as Kind) {
      case "transactions": {
        headers = ["Fecha", "Tipo", "Categoría", "Descripción", "Cliente", "Medio de pago", "Importe", "Origen"];
        for (let off = 0; off < MAX; off += PAGE) {
          let q = supabase
            .from("transactions")
            .select("occurred_on, type, amount, category_id, description, customer_id, payment_method, sale_id")
            .eq("org_id", org.id);
          if (from) q = q.gte("occurred_on", from);
          if (to) q = q.lte("occurred_on", to);
          if (f.type) q = q.eq("type", f.type);
          if (f.category) q = q.eq("category_id", f.category);
          if (f.q) q = q.ilike("description", `%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
          const { data, error } = await q.order("occurred_on", { ascending: false }).order("id").range(off, off + PAGE - 1);
          if (error) throw error;
          for (const t of data ?? []) {
            const amount = Number(t.amount);
            rows.push([
              t.occurred_on,
              t.type === "income" ? "Ingreso" : "Gasto",
              t.category_id ? catName.get(t.category_id) : "Sin categoría",
              t.description,
              t.customer_id ? custName.get(t.customer_id) : null,
              t.payment_method ? PAYMENT_METHOD_LABELS[t.payment_method] : null,
              t.type === "income" ? amount : -amount,
              t.sale_id ? "Venta" : "Manual",
            ]);
          }
          if (!data || data.length < PAGE) break;
        }
        break;
      }
      case "sales": {
        headers = ["Fecha", "Estado", "Cliente", "Total", "Costo", "Ganancia bruta"];
        for (const s of [...ds.sales].filter((s) => within(s.sale_date)).sort((a, b) => b.sale_date.localeCompare(a.sale_date))) {
          rows.push([
            s.sale_date,
            s.status === "completed" ? "Completada" : "Anulada",
            s.customer_id ? custName.get(s.customer_id) : "Consumidor final",
            s.total,
            s.cost_total,
            s.status === "completed" ? s.total - s.cost_total : 0,
          ]);
        }
        break;
      }
      case "customers": {
        headers = ["Cliente", "Email", "Teléfono", "Segmento", "Compras", "Total comprado", "Ticket promedio", "Última compra", "Días sin comprar", "Probabilidad de recompra"];
        const raw = new Map(ds.customers.map((c) => [c.id, c]));
        for (const c of customerInsights(ds.customers, ds.sales, ds.today).sort((a, b) => b.totalSpent - a.totalSpent)) {
          const r = raw.get(c.customerId);
          rows.push([c.name, r?.email, r?.phone, SEGMENT_LABELS[c.segment], c.orders, c.totalSpent, c.avgTicket, c.lastPurchase, c.daysSinceLast, c.repurchase?.score ?? null]);
        }
        break;
      }
      case "inventory": {
        headers = ["Producto", "SKU", "Activo", "Stock", "Stock mínimo", "Costo unitario", "Precio de venta", "Margen %", "Valor al costo"];
        for (const p of ds.products) {
          const m = listMargin(p);
          rows.push([p.name, p.sku, p.active ? "Sí" : "No", p.stock, p.min_stock, p.unit_cost, p.sale_price, m === null ? null : m * 100, p.stock * p.unit_cost]);
        }
        break;
      }
      case "products": {
        const start = from ?? addDays(ds.today, -89);
        const end = to ?? ds.today;
        headers = ["Producto", "Unidades", "Ingresos", "Costo", "Ganancia bruta", "Margen %", "Stock", "Días de stock"];
        const perf = productPerformance(ds.saleItems, ds.sales, ds.products, { from: start, to: end }, daysBetween(start, end) + 1);
        for (const p of perf.sort((a, b) => b.revenue - a.revenue)) {
          rows.push([p.name, p.units, p.revenue, p.cost, p.grossProfit, p.marginPct === null ? null : p.marginPct * 100, p.stock, p.daysOfStock === null ? null : Math.round(p.daysOfStock)]);
        }
        break;
      }
      case "movements": {
        headers = ["Fecha", "Producto", "Tipo", "Cantidad", "Costo unitario", "Motivo"];
        for (let off = 0; off < MAX; off += PAGE) {
          let q = supabase.from("inventory_movements").select("created_at, product_id, type, quantity, unit_cost, reason").eq("org_id", org.id);
          if (from) q = q.gte("created_at", from);
          if (to) q = q.lte("created_at", `${to}T23:59:59.999Z`);
          const { data, error } = await q.order("created_at", { ascending: false }).order("id").range(off, off + PAGE - 1);
          if (error) throw error;
          for (const m of data ?? []) {
            rows.push([m.created_at.slice(0, 10), prodName.get(m.product_id), MOVEMENT_LABELS[m.type] ?? m.type, Number(m.quantity), m.unit_cost === null ? null : Number(m.unit_cost), m.reason]);
          }
          if (!data || data.length < PAGE) break;
        }
        break;
      }
    }
  } catch (e) {
    console.error("[reports] export failed", kind, e);
    return text(500, "No se pudo generar el informe. Intentá nuevamente.");
  }

  await supabase.rpc("log_event", {
    p_org: org.id,
    p_action: "report.exported",
    p_entity_type: "report",
    p_entity_id: kind,
    p_metadata: { kind, from: from ?? null, to: to ?? null, rows: rows.length },
  });

  return new NextResponse(toCsv(headers, rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="nexus-${kind}-${ds.today}.csv"`,
      "cache-control": "no-store",
    },
  });
}
