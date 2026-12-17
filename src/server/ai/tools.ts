import "server-only";
import { z } from "zod";
import type { OrgContext } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { diffDays, isIsoDate } from "@/lib/dates";
import { ilikeAny } from "@/lib/search";
import { getInventoryOverview, getOpenCash, getSalesReport, orgToday } from "@/server/reports";
import { getProductStats } from "@/server/stats";

/**
 * Herramientas de NEXUS AI. Todas son de SOLO LECTURA: consultan la base con la
 * sesión del usuario (RLS + permisos), nunca modifican datos. Cada una se ofrece
 * al modelo solo si el usuario tiene el permiso correspondiente.
 */

const N = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (n: number) => Math.round(n * 100) / 100;

const dateProp = (what: string) => ({ type: "string", description: `${what} en formato AAAA-MM-DD (fecha local del comercio).` });

const rangeSchema = z
  .object({ from: z.string(), to: z.string() })
  .refine((r) => isIsoDate(r.from) && isIsoDate(r.to), "Fechas inválidas: usá AAAA-MM-DD.")
  .refine((r) => r.from <= r.to, "La fecha inicial debe ser anterior o igual a la final.")
  .refine((r) => diffDays(r.to, r.from) <= 731, "El período no puede superar los 2 años.");

export interface AiTool {
  name: string;
  description: string;
  input_schema: { type: "object"; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
  allowed: (ctx: OrgContext) => boolean;
  run: (ctx: OrgContext, input: unknown) => Promise<unknown>;
}

const RANGE_PROPS = { from: dateProp("Fecha inicial"), to: dateProp("Fecha final (inclusive)") };

export const AI_TOOLS: AiTool[] = [
  {
    name: "sales_summary",
    description:
      "Resumen de ventas de un período: facturación, cantidad de ventas, ticket promedio, unidades, descuentos, anulaciones, ventas por medio de pago, por categoría, por día, por hora y por día de la semana, y los productos más vendidos. Incluye ganancia bruta solo si el usuario puede ver costos.",
    input_schema: { type: "object", properties: RANGE_PROPS, required: ["from", "to"], additionalProperties: false },
    allowed: (ctx) => can(ctx, "dashboard:view") || can(ctx, "stats:view"),
    async run(ctx, input) {
      const { from, to } = rangeSchema.parse(input);
      const r = await getSalesReport(ctx, from, to);
      const cost = can(ctx, "products:view_cost");
      const finance = can(ctx, "finance:view");
      const days = diffDays(to, from) + 1;
      return {
        from,
        to,
        days,
        sales_total: r.sales_total,
        sales_count: r.sales_count,
        avg_ticket: round2(r.avg_ticket),
        items_sold: r.items_sold,
        discount_total: r.discount_total,
        cancelled_count: r.cancelled_count,
        ...(cost ? { cost_total: r.cost_total, gross_profit: r.gross_profit, margin_pct: r.sales_total ? round2((r.gross_profit / r.sales_total) * 100) : null } : { cost_info: "El usuario no tiene permiso para ver costos ni ganancias." }),
        ...(finance ? { other_income_total: r.income_total, operating_expense_total: r.operating_expense_total } : {}),
        by_method: r.by_method.map((m) => ({ name: m.name, total: m.total, count: m.count })),
        by_category: r.by_category.map((c) => ({ name: c.name, total: c.total, ...(cost ? { profit: c.profit } : {}) })),
        top_products: r.top_products.slice(0, 10).map((p) => ({ name: p.name, quantity: p.quantity, total: p.total, ...(cost ? { profit: p.profit } : {}) })),
        by_day: days <= 62 ? r.by_day.map((d) => ({ date: d.date, total: d.total, count: d.count })) : "Período largo: pedí rangos de hasta 62 días para ver el detalle diario.",
        by_hour: r.by_hour.filter((h) => h.count > 0),
        by_weekday: r.by_weekday.filter((d) => d.count > 0).map((d) => ({ dow: d.dow, dow_note: "1 = lunes … 7 = domingo", total: d.total, count: d.count })),
      };
    },
  },
  {
    name: "product_ranking",
    description:
      "Ranking de productos en un período. order: revenue (más facturan), quantity (más unidades), profit (más ganancia; requiere permiso de costos), least (menos vendidos entre los que se vendieron), cover (los que se agotan antes según el ritmo de venta), not_sold (productos con stock que no se vendieron). Devuelve cantidad, facturación, participación, ventas por día, stock y días de stock estimados.",
    input_schema: {
      type: "object",
      properties: {
        ...RANGE_PROPS,
        order: { type: "string", enum: ["revenue", "quantity", "profit", "least", "cover", "not_sold"] },
        limit: { type: "integer", description: "Cantidad de productos a devolver (1 a 30)." },
      },
      required: ["from", "to", "order", "limit"],
      additionalProperties: false,
    },
    allowed: (ctx) => can(ctx, "dashboard:view") || can(ctx, "stats:view"),
    async run(ctx, input) {
      const p = rangeSchema
        .and(z.object({ order: z.enum(["revenue", "quantity", "profit", "least", "cover", "not_sold"]), limit: z.number().int() }))
        .parse(input);
      const limit = Math.min(Math.max(p.limit, 1), 30);
      const s = await getProductStats(ctx, p.from, p.to, 500);
      if (p.order === "not_sold") {
        return { from: p.from, to: p.to, order: p.order, total_not_sold: s.not_sold.length, products: s.not_sold.slice(0, limit) };
      }
      if (p.order === "profit" && !s.view_cost) return { error: "El usuario no tiene permiso para ver costos ni ganancias." };
      const list = [...s.products];
      switch (p.order) {
        case "quantity":
          list.sort((a, b) => b.quantity - a.quantity);
          break;
        case "profit":
          list.sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0));
          break;
        case "least":
          list.sort((a, b) => a.revenue - b.revenue);
          break;
        case "cover":
          list.sort((a, b) => (a.days_cover ?? Infinity) - (b.days_cover ?? Infinity));
          break;
        default:
          list.sort((a, b) => b.revenue - a.revenue);
      }
      return {
        from: p.from,
        to: p.to,
        days: s.days,
        order: p.order,
        products_sold: s.products_sold,
        products: list.slice(0, limit).map((x) => ({
          name: x.name,
          category: x.category,
          unit: x.unit,
          quantity: x.quantity,
          revenue: x.revenue,
          share_pct: x.share_pct,
          ...(s.view_cost ? { profit: x.profit, margin_pct: x.margin_pct } : {}),
          daily_qty: x.daily_qty,
          stock: x.stock,
          days_cover: x.days_cover,
          last_sale: x.last_sale,
        })),
      };
    },
  },
  {
    name: "inventory_status",
    description:
      "Estado actual del inventario: productos activos, stock bajo el mínimo, agotados, lotes por vencer, productos sin movimiento y valor del stock (a precio de venta y, si el usuario puede ver costos, a costo).",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    allowed: (ctx) => can(ctx, "products:view"),
    async run(ctx) {
      const o = await getInventoryOverview(ctx, 30);
      return {
        today: o.today,
        active_products: o.active_products,
        low_stock_count: o.low_stock_count,
        out_of_stock_count: o.out_of_stock_count,
        stock_value_sale: o.stock_value_sale,
        stock_value_cost: o.stock_value_cost,
        low_stock: o.low_stock.map((p) => ({ name: p.name, unit: p.unit, stock: p.stock, min_stock: p.min_stock, supplier: p.supplier })),
        expiring: o.expiring.map((l) => ({ name: l.name, lot: l.lot_code, expires_on: l.expires_on, quantity: l.quantity, days_left: l.days_left })),
        no_movement_days: o.no_movement_days,
        no_movement: o.no_movement.map((p) => ({ name: p.name, stock: p.stock, last_sale: p.last_sale })),
      };
    },
  },
  {
    name: "search_products",
    description: "Busca productos por nombre, marca, código interno o código de barras. Devuelve precio de venta, stock, mínimo, categoría y (si el usuario puede verlo) costo.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Texto a buscar (2 a 60 caracteres)." } }, required: ["query"], additionalProperties: false },
    allowed: (ctx) => can(ctx, "products:view"),
    async run(ctx, input) {
      const { query } = z.object({ query: z.string().trim().min(2).max(60) }).parse(input);
      const or = ilikeAny(query, ["name", "brand", "code", "barcode"]);
      if (!or) return { query, results: [] };
      const cost = can(ctx, "products:view_cost");
      const { data, error } = await ctx.supabase
        .from("products")
        .select(`name, brand, code, barcode, unit, sale_price, stock, min_stock, active${cost ? ", cost_price" : ""}, categories(name)`)
        .eq("org_id", ctx.org.id)
        .or(or)
        .order("name")
        .limit(15);
      if (error) throw error;
      return { query, results: data ?? [] };
    },
  },
  {
    name: "cash_status",
    description: "Cajas abiertas ahora con el efectivo esperado en cada cajón, y los últimos cierres de caja con esperado, contado y diferencia.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    allowed: (ctx) => can(ctx, "cash:operate") || can(ctx, "cash:history"),
    async run(ctx) {
      const [open, closed] = await Promise.all([
        getOpenCash(ctx),
        ctx.supabase
          .from("cash_sessions")
          .select("number, opened_at, closed_at, opening_amount, expected_cash, counted_cash, difference, cash_registers(name)")
          .eq("org_id", ctx.org.id)
          .eq("status", "closed")
          .order("closed_at", { ascending: false })
          .limit(5),
      ]);
      if (closed.error) throw closed.error;
      return { open_sessions: open.map((s) => ({ number: s.number, register: s.register, opened_at: s.opened_at, expected_cash: s.expected })), last_closed: closed.data ?? [] };
    },
  },
  {
    name: "supplier_debts",
    description: "Deuda pendiente con proveedores: compras con saldo impago, agrupadas por proveedor, con vencimientos.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    allowed: (ctx) => can(ctx, "purchases:manage") || can(ctx, "finance:view"),
    async run(ctx) {
      const { data, error } = await ctx.supabase
        .from("purchases")
        .select("number, invoice_number, created_at, due_date, total, paid_amount, balance, suppliers(name)")
        .eq("org_id", ctx.org.id)
        .gt("balance", 0)
        .order("due_date", { ascending: true, nullsFirst: false })
        .limit(200);
      if (error) throw error;
      const today = orgToday(ctx);
      const rows = (data ?? []) as unknown as { number: number; invoice_number: string | null; created_at: string; due_date: string | null; total: number; paid_amount: number; balance: number; suppliers: { name: string } | null }[];
      const bySupplier = new Map<string, { supplier: string; debt: number; overdue: number; purchases: number }>();
      for (const r of rows) {
        const name = r.suppliers?.name ?? "Sin proveedor";
        const e = bySupplier.get(name) ?? { supplier: name, debt: 0, overdue: 0, purchases: 0 };
        e.debt = round2(e.debt + N(r.balance));
        if (r.due_date && r.due_date < today) e.overdue = round2(e.overdue + N(r.balance));
        e.purchases += 1;
        bySupplier.set(name, e);
      }
      return {
        today,
        total_debt: round2(rows.reduce((s, r) => s + N(r.balance), 0)),
        by_supplier: [...bySupplier.values()].sort((a, b) => b.debt - a.debt),
        purchases: rows.slice(0, 40).map((r) => ({ number: r.number, supplier: r.suppliers?.name, invoice: r.invoice_number, date: r.created_at.slice(0, 10), due_date: r.due_date, total: N(r.total), paid: N(r.paid_amount), balance: N(r.balance) })),
      };
    },
  },
  {
    name: "finance_summary",
    description: "Ingresos y egresos registrados en Finanzas en un período (ventas cobradas, pagos a proveedores, gastos como alquiler o servicios), totales y por categoría. Los movimientos anulados se compensan con contraasientos y ya están netos.",
    input_schema: { type: "object", properties: RANGE_PROPS, required: ["from", "to"], additionalProperties: false },
    allowed: (ctx) => can(ctx, "finance:view"),
    async run(ctx, input) {
      const { from, to } = rangeSchema.parse(input);
      const { data, error } = await ctx.supabase
        .from("finance_movements")
        .select("kind, amount, finance_categories(name)")
        .eq("org_id", ctx.org.id)
        .gte("occurred_on", from)
        .lte("occurred_on", to)
        .limit(100000);
      if (error) throw error;
      const rows = (data ?? []) as unknown as { kind: "income" | "expense"; amount: number; finance_categories: { name: string } | null }[];
      const cats = new Map<string, { kind: string; category: string; total: number }>();
      let income = 0;
      let expense = 0;
      for (const r of rows) {
        const a = N(r.amount);
        if (r.kind === "income") income += a;
        else expense += a;
        const key = `${r.kind}:${r.finance_categories?.name ?? "Sin categoría"}`;
        const e = cats.get(key) ?? { kind: r.kind, category: r.finance_categories?.name ?? "Sin categoría", total: 0 };
        e.total = round2(e.total + a);
        cats.set(key, e);
      }
      return { from, to, income_total: round2(income), expense_total: round2(expense), net: round2(income - expense), by_category: [...cats.values()].filter((c) => c.total !== 0).sort((a, b) => b.total - a.total) };
    },
  },
];

export function toolsFor(ctx: OrgContext) {
  return AI_TOOLS.filter((t) => t.allowed(ctx));
}
