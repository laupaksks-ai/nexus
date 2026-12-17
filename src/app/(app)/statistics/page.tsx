import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { HourlyChart, SalesChart, WeekdayChart } from "@/components/charts/lazy";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { addDays, diffDays, resolveRange } from "@/lib/dates";
import { delta, formatDate, formatMoney, formatNumber, formatPercent, formatQty } from "@/lib/format";
import { cn } from "@/lib/utils";
import { firstParam } from "@/lib/search";
import { getSalesReport, orgToday } from "@/server/reports";
import { getProductStats, type ProductStat } from "@/server/stats";

export const metadata: Metadata = { title: "Estadísticas" };

const SORTS = [
  { key: "revenue", label: "Más facturan" },
  { key: "quantity", label: "Más unidades" },
  { key: "profit", label: "Más ganancia", cost: true },
  { key: "margin", label: "Mejor margen", cost: true },
  { key: "least", label: "Menos vendidos" },
  { key: "cover", label: "Se agotan pronto" },
  { key: "not_sold", label: "Sin ventas" },
] as const;
type SortKey = (typeof SORTS)[number]["key"];

function sortProducts(list: ProductStat[], key: SortKey): ProductStat[] {
  const l = [...list];
  switch (key) {
    case "quantity":
      return l.sort((a, b) => b.quantity - a.quantity);
    case "profit":
      return l.sort((a, b) => (b.profit ?? 0) - (a.profit ?? 0));
    case "margin":
      return l.filter((p) => p.margin_pct !== null).sort((a, b) => (b.margin_pct ?? 0) - (a.margin_pct ?? 0));
    case "least":
      return l.sort((a, b) => a.revenue - b.revenue);
    case "cover":
      return l.filter((p) => p.days_cover !== null || p.stock <= 0).sort((a, b) => (a.stock <= 0 ? -1 : (a.days_cover ?? 0)) - (b.stock <= 0 ? -1 : (b.days_cover ?? 0)));
    default:
      return l.sort((a, b) => b.revenue - a.revenue);
  }
}

export default async function StatisticsPage({ searchParams }: PageProps<"/statistics">) {
  const ctx = await requireOrg("stats:view");
  const sp = await searchParams;
  const today = orgToday(ctx);
  const range = resolveRange({ period: firstParam(sp.period) ?? "30d", from: firstParam(sp.from), to: firstParam(sp.to) }, today);
  const viewCost = can(ctx, "products:view_cost");
  const sortParam = firstParam(sp.sort) ?? "revenue";
  const sort = (SORTS.find((s) => s.key === sortParam && (!("cost" in s) || viewCost))?.key ?? "revenue") as SortKey;

  const [report, previous, stats] = await Promise.all([
    getSalesReport(ctx, range.from, range.to),
    getSalesReport(ctx, range.prevFrom, range.prevTo),
    getProductStats(ctx, range.from, range.to, 500),
  ]);

  const multiDay = range.from !== range.to;
  const byDay = new Map(report.by_day.map((d) => [d.date, d]));
  const days = multiDay
    ? Array.from({ length: diffDays(range.to, range.from) + 1 }, (_, i) => {
        const date = addDays(range.from, i);
        const d = byDay.get(date) ?? { date, total: 0, count: 0, profit: 0 };
        return viewCost ? d : { ...d, profit: 0 };
      })
    : [];
  const margin = report.sales_total > 0 ? (report.gross_profit / report.sales_total) * 100 : null;
  const prevMargin = previous.sales_total > 0 ? (previous.gross_profit / previous.sales_total) * 100 : null;
  const unitsPerSale = report.sales_count ? report.items_sold / report.sales_count : 0;
  const categoryTotal = report.by_category.reduce((s, c) => s + c.total, 0);
  const products = sort === "not_sold" ? [] : sortProducts(stats.products, sort).slice(0, 50);
  const periodQuery = `period=${range.key}${range.key === "custom" ? `&from=${range.from}&to=${range.to}` : ""}`;

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Estadísticas"
        description={`${range.label} · ${formatDate(range.from)} al ${formatDate(range.to)}, comparado con ${formatDate(range.prevFrom)} al ${formatDate(range.prevTo)}. Todo sale de tus ventas registradas.`}
        actions={
          <>
            <PeriodFilter basePath="/statistics" range={range} extra={{ sort: sort === "revenue" ? undefined : sort }} />
            <Button asChild variant="outline">
              <a href={`/statistics/export?from=${range.from}&to=${range.to}`}>
                <Download /> CSV
              </a>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Facturación" value={formatMoney(report.sales_total, { compact: true })} change={delta(report.sales_total, previous.sales_total)} accent />
        {viewCost ? (
          <StatCard
            label="Margen bruto"
            value={margin === null ? "—" : formatPercent(margin)}
            hint={`Ganancia ${formatMoney(report.gross_profit, { compact: true })}${prevMargin !== null ? ` · antes ${formatPercent(prevMargin)}` : ""}`}
            change={delta(report.gross_profit, previous.gross_profit)}
            tone={report.gross_profit > 0 ? "success" : "default"}
          />
        ) : (
          <StatCard label="Unidades vendidas" value={formatNumber(report.items_sold)} change={delta(report.items_sold, previous.items_sold)} />
        )}
        <StatCard
          label="Ticket promedio"
          value={report.sales_count ? formatMoney(report.avg_ticket, { compact: true }) : "—"}
          change={delta(report.avg_ticket, previous.avg_ticket)}
          hint={report.sales_count ? `${formatNumber(unitsPerSale, 1)} unidades por venta` : undefined}
        />
        <StatCard label="Ventas" value={formatNumber(report.sales_count, 0)} change={delta(report.sales_count, previous.sales_count)} hint={`${stats.products_sold} productos distintos`} />
      </div>

      {report.sales_count === 0 ? (
        <EmptyState icon={BarChart3} title="No hay ventas en este período" description="Elegí otro período o registrá ventas para ver las estadísticas." />
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-3">
            {multiDay ? (
              <Card className="xl:col-span-3">
                <CardHeader>
                  <div>
                    <CardTitle>Evolución diaria</CardTitle>
                    <CardDescription>{viewCost ? "Barras: facturación · línea: ganancia bruta." : "Facturación por día."}</CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <SalesChart data={days} />
                </CardContent>
              </Card>
            ) : null}
            <Card className="xl:col-span-2">
              <CardHeader>
                <div>
                  <CardTitle>Horarios de venta</CardTitle>
                  <CardDescription>Facturación por franja horaria: útil para decidir turnos y reposición.</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <HourlyChart data={report.by_hour} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Días de la semana</CardTitle>
                  <CardDescription>{multiDay ? "Facturación acumulada por día." : "Elegí un período más largo para comparar días."}</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <WeekdayChart data={report.by_weekday} />
              </CardContent>
            </Card>
          </div>

          <Card className="gap-0 py-0">
            <CardHeader className="py-4">
              <div>
                <CardTitle>Categorías</CardTitle>
                <CardDescription>Qué parte de la facturación {viewCost ? "y de la ganancia " : ""}aporta cada categoría.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="px-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Categoría</TableHead>
                    <TableHead className="text-right">Facturación</TableHead>
                    <TableHead className="text-right">Participación</TableHead>
                    {viewCost ? <TableHead className="text-right">Ganancia</TableHead> : null}
                    {viewCost ? <TableHead className="pr-5 text-right">Margen</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {report.by_category.map((c) => (
                    <TableRow key={c.name}>
                      <TableCell className="pl-5">{c.name}</TableCell>
                      <TableCell className="text-right tabular">{formatMoney(c.total)}</TableCell>
                      <TableCell className="text-right tabular">{formatPercent(categoryTotal ? (c.total / categoryTotal) * 100 : 0)}</TableCell>
                      {viewCost ? <TableCell className="text-right tabular">{formatMoney(c.profit)}</TableCell> : null}
                      {viewCost ? <TableCell className="pr-5 text-right tabular">{c.total > 0 ? formatPercent((c.profit / c.total) * 100) : "—"}</TableCell> : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      <Card className="gap-0 py-0">
        <CardHeader className="py-4">
          <div>
            <CardTitle>Productos</CardTitle>
            <CardDescription>
              “Se agotan pronto” estima los días que alcanza el stock al ritmo de venta del período. “Sin ventas” muestra productos con stock que no se vendieron en el período.
            </CardDescription>
          </div>
        </CardHeader>
        <div className="flex flex-wrap gap-1 border-y border-border px-4 py-2">
          {SORTS.filter((s) => !("cost" in s) || viewCost).map((s) => (
            <Link
              key={s.key}
              href={`/statistics?${periodQuery}${s.key === "revenue" ? "" : `&sort=${s.key}`}`}
              className={cn("rounded-md px-3 py-1.5 text-sm transition-colors", s.key === sort ? "bg-primary/15 font-medium text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")}
            >
              {s.label}
            </Link>
          ))}
        </div>
        <CardContent className="px-0">
          {sort === "not_sold" ? (
            stats.not_sold.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">Todos los productos con stock tuvieron ventas en el período.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Producto</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead className="text-right">Valor a precio de venta</TableHead>
                    <TableHead className="pr-5 text-right">Última venta</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.not_sold.slice(0, 50).map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="pl-5">
                        <Link href={`/products/${p.id}`} className="hover:underline">
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular">{formatQty(p.stock, p.unit)}</TableCell>
                      <TableCell className="text-right tabular">{formatMoney(p.stock_value)}</TableCell>
                      <TableCell className="pr-5 text-right text-sm text-muted-foreground">{p.last_sale ? formatDate(p.last_sale) : "Nunca"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )
          ) : products.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No hay productos vendidos en el período.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 pl-5">#</TableHead>
                  <TableHead>Producto</TableHead>
                  <TableHead className="text-right">Vendido</TableHead>
                  <TableHead className="text-right">Facturación</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Particip.</TableHead>
                  {viewCost ? <TableHead className="hidden text-right lg:table-cell">Ganancia</TableHead> : null}
                  {viewCost ? <TableHead className="hidden text-right lg:table-cell">Margen</TableHead> : null}
                  <TableHead className="pr-5 text-right">Stock / alcanza</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((p, i) => (
                  <TableRow key={p.id}>
                    <TableCell className="pl-5 text-xs text-muted-foreground tabular">{i + 1}</TableCell>
                    <TableCell>
                      <Link href={`/products/${p.id}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{p.category ?? "Sin categoría"}</span>
                    </TableCell>
                    <TableCell className="text-right tabular">
                      {formatQty(p.quantity, p.unit)}
                      <span className="block text-xs text-muted-foreground">{formatNumber(p.daily_qty, 1)}/día</span>
                    </TableCell>
                    <TableCell className="text-right font-medium tabular">{formatMoney(p.revenue)}</TableCell>
                    <TableCell className="hidden text-right tabular md:table-cell">{formatPercent(p.share_pct)}</TableCell>
                    {viewCost ? <TableCell className="hidden text-right tabular lg:table-cell">{formatMoney(p.profit)}</TableCell> : null}
                    {viewCost ? <TableCell className="hidden text-right tabular lg:table-cell">{p.margin_pct === null ? "—" : formatPercent(p.margin_pct)}</TableCell> : null}
                    <TableCell className="pr-5 text-right tabular">
                      {formatQty(p.stock, p.unit)}
                      <span className={cn("block text-xs", p.stock <= 0 ? "text-destructive" : p.days_cover !== null && p.days_cover < 7 ? "text-warning" : "text-muted-foreground")}>
                        {p.stock <= 0 ? "Agotado" : p.days_cover === null ? "—" : `≈ ${formatNumber(p.days_cover, 0)} días`}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
