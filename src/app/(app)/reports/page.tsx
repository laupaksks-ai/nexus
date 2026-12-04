import type { Metadata } from "next";
import { Boxes, Download, FileSpreadsheet, PackageSearch, Receipt, ShoppingBag, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarList } from "@/components/charts/bar-list";
import { DeltaBadge } from "@/components/shared/delta-badge";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodSelect } from "@/components/shared/period-select";
import { customerInsights, SEGMENT_LABELS, type CustomerSegment } from "@/lib/analytics/customers";
import { daysBetween, isPeriodPreset, PERIOD_LABELS, resolvePeriod } from "@/lib/analytics/dates";
import { categoryBreakdown, pctChange, summarizePeriod } from "@/lib/analytics/kpis";
import { productPerformance, stockAlerts } from "@/lib/analytics/products";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime, formatMoney, formatNumber, formatPercent, formatRange } from "@/lib/format";
import { loadDataset } from "@/server/dataset";
import { orgUsage } from "@/server/plans";
import { PrintButton } from "@/modules/reports/print-button";

export const metadata: Metadata = { title: "Informes" };

const EXPORTS = [
  { kind: "transactions", title: "Movimientos financieros", desc: "Ingresos y gastos con categoría, cliente y medio de pago.", icon: Receipt, dated: true },
  { kind: "sales", title: "Ventas", desc: "Cada venta con total, costo y ganancia bruta.", icon: ShoppingBag, dated: true },
  { kind: "products", title: "Rendimiento de productos", desc: "Unidades, ingresos, margen y días de stock del período.", icon: PackageSearch, dated: true },
  { kind: "movements", title: "Movimientos de inventario", desc: "Libro de stock: compras, ventas, ajustes y devoluciones.", icon: Boxes, dated: true },
  { kind: "customers", title: "Clientes", desc: "Segmento, compras, ticket promedio y probabilidad de recompra.", icon: Users, dated: false },
  { kind: "inventory", title: "Inventario actual", desc: "Stock, costo, precio, margen y valorización.", icon: FileSpreadsheet, dated: false },
] as const;

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const ctx = await requireOrg("reports:export");
  const sp = await searchParams;
  const period = isPeriodPreset(sp.period) ? sp.period : "last_month";
  const [ds, usage] = await Promise.all([loadDataset(ctx), orgUsage(ctx)]);
  const money = (n: number) => formatMoney(n, ds.currency);

  const { current, previous } = resolvePeriod(period, ds.today);
  const cur = summarizePeriod(ds.transactions, ds.sales, current);
  const prev = summarizePeriod(ds.transactions, ds.sales, previous);
  const days = daysBetween(current.from, current.to) + 1;
  const products = productPerformance(ds.saleItems, ds.sales, ds.products, current, days).sort((a, b) => b.revenue - a.revenue);
  const expenses = categoryBreakdown(ds.transactions, ds.categories, "expense", current);
  const income = categoryBreakdown(ds.transactions, ds.categories, "income", current);
  const segments = customerInsights(ds.customers, ds.sales, ds.today).reduce(
    (acc, c) => ((acc[c.segment] = (acc[c.segment] ?? 0) + 1), acc),
    {} as Partial<Record<CustomerSegment, number>>,
  );
  const alerts = stockAlerts(ds.products);
  const reportQuota = usage.find((u) => u.metric === "reports");
  const hasData = cur.revenue + cur.expenses > 0 || cur.salesCount > 0;

  const rows: { label: string; cur: number; prev: number; fmt: (n: number) => string; inverse?: boolean }[] = [
    { label: "Ingresos", cur: cur.revenue, prev: prev.revenue, fmt: money },
    { label: "Gastos", cur: cur.expenses, prev: prev.expenses, fmt: money, inverse: true },
    { label: "Resultado neto", cur: cur.net, prev: prev.net, fmt: money },
    { label: "Ventas completadas", cur: cur.salesCount, prev: prev.salesCount, fmt: formatNumber },
    { label: "Facturado en ventas", cur: cur.salesTotal, prev: prev.salesTotal, fmt: money },
    { label: "Ganancia bruta", cur: cur.grossProfit, prev: prev.grossProfit, fmt: money },
    { label: "Clientes activos", cur: cur.activeCustomers, prev: prev.activeCustomers, fmt: formatNumber },
  ];
  const range = `from=${current.from}&to=${current.to}`;

  return (
    <>
      <PageHeader
        eyebrow="Informes"
        title="Informe ejecutivo"
        description={`${PERIOD_LABELS[period]} (${formatRange(current.from, current.to)}) comparado con ${formatRange(previous.from, previous.to)}. Calculado con los datos registrados en ${ctx.org.name}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <PeriodSelect value={period} />
            <PrintButton />
          </div>
        }
      />

      <div className="hidden print:block print:mb-4 text-xs text-neutral-600">
        NEXUS · {ctx.org.name}
        {ctx.org.is_demo ? " · DATOS FICTICIOS DE DEMOSTRACIÓN" : ""} · Generado {formatDateTime(new Date().toISOString())}
      </div>

      {!hasData ? (
        <Card className="mb-4">
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No hay movimientos registrados en este período. Elegí otro período o cargá ventas y movimientos financieros.
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Resumen del período</CardTitle>
              <CardDescription>Variación respecto del período anterior equivalente</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Indicador</TableHead>
                  <TableHead className="text-right">Período</TableHead>
                  <TableHead className="text-right">Anterior</TableHead>
                  <TableHead className="text-right">Variación</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.label}>
                    <TableCell className="font-medium">{r.label}</TableCell>
                    <TableCell className="text-right tabular">{r.fmt(r.cur)}</TableCell>
                    <TableCell className="text-right tabular text-muted-foreground">{r.fmt(r.prev)}</TableCell>
                    <TableCell className="text-right">
                      <DeltaBadge value={pctChange(r.cur, r.prev)} inverse={r.inverse} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-3 text-xs text-muted-foreground">
              Margen neto: {cur.netMargin === null ? "—" : formatPercent(cur.netMargin)} · Margen bruto de ventas:{" "}
              {cur.grossMargin === null ? "—" : formatPercent(cur.grossMargin)} · Ticket promedio: {cur.avgTicket === null ? "—" : money(cur.avgTicket)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Clientes por segmento</CardTitle>
              <CardDescription>Estado actual de la cartera</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <BarList
              format={formatNumber}
              emptyText="Todavía no hay clientes."
              items={(Object.keys(SEGMENT_LABELS) as CustomerSegment[])
                .filter((s) => segments[s])
                .map((s) => ({ key: s, label: SEGMENT_LABELS[s], value: segments[s] ?? 0 }))}
            />
          </CardContent>
        </Card>
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Ingresos por categoría</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList format={money} items={income.slice(0, 8).map((c) => ({ key: c.categoryId ?? "none", label: c.name, value: c.total, hint: formatPercent(c.share) }))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Gastos por categoría</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList format={money} items={expenses.slice(0, 8).map((c) => ({ key: c.categoryId ?? "none", label: c.name, value: c.total, hint: formatPercent(c.share) }))} />
          </CardContent>
        </Card>
        <Card className="lg:col-span-2 xl:col-span-1">
          <CardHeader>
            <CardTitle>Productos más vendidos</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              format={money}
              items={products.slice(0, 8).map((p) => ({
                key: p.productId,
                label: p.name,
                value: p.revenue,
                hint: `${formatNumber(p.units)} u. · margen ${p.marginPct === null ? "—" : formatPercent(p.marginPct)}`,
              }))}
            />
          </CardContent>
        </Card>
      </section>

      {alerts.length > 0 ? (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Stock bajo o agotado</CardTitle>
            <Badge variant="warning">{alerts.length}</Badge>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {alerts.map((a) => (
              <Badge key={a.productId} variant={a.severity === "out" ? "destructive" : "warning"}>
                {a.name}: {formatNumber(a.stock)} (mín. {formatNumber(a.minStock)})
              </Badge>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <section className="mt-8 print:hidden">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Exportar datos (CSV)</h2>
            <p className="text-sm text-muted-foreground">
              Compatible con Excel y Google Sheets (separador “;”). Los informes con fecha usan el período seleccionado.
            </p>
          </div>
          {reportQuota ? (
            <Badge variant="outline">
              Exportaciones este mes: {formatNumber(reportQuota.used)}
              {reportQuota.max_value === null ? "" : ` / ${formatNumber(reportQuota.max_value)}`}
            </Badge>
          ) : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {EXPORTS.map((e) => (
            <Card key={e.kind} className="gap-3">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
                    <e.icon className="size-4" />
                  </span>
                  <div>
                    <CardTitle className="text-sm">{e.title}</CardTitle>
                    <CardDescription className="text-xs">{e.dated ? formatRange(current.from, current.to) : "Estado actual"}</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between gap-3">
                <p className="text-sm text-muted-foreground">{e.desc}</p>
                <Button asChild variant="outline" size="sm" className="self-start">
                  <a href={`/api/reports/${e.kind}${e.dated ? `?${range}` : ""}`} download>
                    <Download /> Descargar CSV
                  </a>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </>
  );
}
