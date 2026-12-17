import { NextResponse, type NextRequest } from "next/server";
import { can } from "@/lib/auth/permissions";
import { getOrgContext } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { isIsoDate } from "@/lib/dates";
import { getProductStats } from "@/server/stats";

/** Exporta las estadísticas por producto del período en CSV (Excel en español). */
export async function GET(request: NextRequest) {
  const ctx = await getOrgContext();
  if (!ctx || !can(ctx, "stats:view")) return new NextResponse("No autorizado", { status: 403 });
  const from = request.nextUrl.searchParams.get("from");
  const to = request.nextUrl.searchParams.get("to");
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) return new NextResponse("Período inválido", { status: 400 });
  try {
    const stats = await getProductStats(ctx, from, to, 1000);
    const cost = stats.view_cost;
    const headers = ["Producto", "Categoría", "Unidades vendidas", "Facturación", "Participación %", ...(cost ? ["Ganancia", "Margen %"] : []), "Ventas por día", "Stock", "Días de stock"];
    const rows = stats.products.map((p) => [
      p.name,
      p.category ?? "",
      p.quantity,
      p.revenue,
      p.share_pct,
      ...(cost ? [p.profit, p.margin_pct] : []),
      p.daily_qty,
      p.stock,
      p.days_cover,
    ]);
    return new NextResponse(toCsv(headers, rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="estadisticas-${from}-a-${to}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new NextResponse("No se pudo exportar", { status: 500 });
  }
}
