import { NextResponse } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getOrgContext } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { todayIn } from "@/lib/dates";
import { UNIT_LABELS } from "@/lib/labels";
import type { ProductUnit } from "@/types/domain";

/** Exporta el catálogo en CSV (mismo formato que acepta la importación). */
export async function GET() {
  const ctx = await getOrgContext();
  if (!ctx || !can(ctx, "products:view")) return new NextResponse("No autorizado", { status: 403 });
  const viewCost = can(ctx, "products:view_cost");

  const rows: (string | number | null)[][] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await ctx.supabase
      .from("products")
      .select("code, barcode, name, brand, description, unit, cost_price, sale_price, stock, min_stock, active, categories(name), suppliers(name)")
      .eq("org_id", ctx.org.id)
      .order("name")
      .range(from, from + PAGE - 1);
    if (error) return new NextResponse("No se pudo exportar", { status: 500 });
    for (const p of (data ?? []) as unknown as {
      code: string;
      barcode: string | null;
      name: string;
      brand: string | null;
      description: string | null;
      unit: ProductUnit;
      cost_price: number;
      sale_price: number;
      stock: number;
      min_stock: number;
      active: boolean;
      categories: { name: string } | null;
      suppliers: { name: string } | null;
    }[]) {
      rows.push([
        p.code,
        p.barcode,
        p.name,
        p.categories?.name ?? null,
        p.brand,
        p.description,
        UNIT_LABELS[p.unit],
        ...(viewCost ? [Number(p.cost_price)] : []),
        Number(p.sale_price),
        Number(p.stock),
        Number(p.min_stock),
        p.suppliers?.name ?? null,
        p.active ? "Sí" : "No",
      ]);
    }
    if (!data || data.length < PAGE) break;
  }
  const headers = ["Código", "Código de barras", "Nombre", "Categoría", "Marca", "Descripción", "Unidad", ...(viewCost ? ["Costo"] : []), "Precio venta", "Stock", "Stock mínimo", "Proveedor", "Activo"];
  const csv = toCsv(headers, rows);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="productos-${todayIn(ctx.org.timezone)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
