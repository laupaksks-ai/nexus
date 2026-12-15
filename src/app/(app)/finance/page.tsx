import type { Metadata } from "next";
import { ArrowDownRight, ArrowUpRight, Download, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { BarList } from "@/modules/finance/bar-list";
import { TrendChart } from "@/modules/finance/charts";
import { periodParams, resolvePeriod } from "@/modules/finance/period";
import { PeriodFilter } from "@/modules/finance/period-filter";
import { bucketLabel, delta, financeBreakdownSchema, financeSummarySchema, type FinanceSummary } from "@/modules/finance/report";
import { EXPENSE_CATEGORY_LABELS, SCOPE_LABELS, type ExpenseCategory, type ExpenseScope } from "@/modules/finance/schema";

export const metadata: Metadata = { title: "Reportes" };

const EXPORTS = [
  { kind: "payments", label: "Cobros" },
  { kind: "expenses", label: "Gastos" },
  { kind: "sales", label: "Ventas" },
  { kind: "repairs", label: "Reparaciones entregadas" },
] as const;

export default async function ReportsPage({ searchParams }: PageProps<"/finance">) {
  const ctx = await requireTenant("reports:read");
  const sp = await searchParams;
  const period = resolvePeriod(sp, ctx.tenant.timezone);
  const t = ctx.tenant.id;

  const [cur, prev, series, breakdown] = await Promise.all([
    ctx.supabase.rpc("finance_summary", { p_tenant: t, p_from: period.fromIso, p_to: period.toIso }),
    ctx.supabase.rpc("finance_summary", { p_tenant: t, p_from: period.previous.fromIso, p_to: period.previous.toIso }),
    ctx.supabase.rpc("finance_series", { p_tenant: t, p_from: period.fromIso, p_to: period.toIso, p_bucket: period.bucket }),
    ctx.supabase.rpc("finance_breakdown", { p_tenant: t, p_from: period.fromIso, p_to: period.toIso }),
  ]);
  for (const r of [cur, prev, series, breakdown]) if (r.error) throw r.error;
  const s = financeSummarySchema.parse(cur.data);
  const p = financeSummarySchema.parse(prev.data);
  const b = financeBreakdownSchema.parse(breakdown.data);
  const trend = (series.data ?? []).map((r) => ({
    bucket: r.bucket ?? "",
    label: bucketLabel(r.bucket ?? "", period.bucket),
    revenue: Number(r.revenue ?? 0),
    profit: Number(r.profit ?? 0),
    collected: Number(r.collected ?? 0),
    expenses: Number(r.expenses ?? 0),
    materials: Number(r.materials ?? 0),
  }));
  const qs = new URLSearchParams(periodParams(period)).toString();
  const prevLabel = `${formatDate(period.previous.from)} al ${formatDate(period.previous.to)}`;

  return (
    <>
      <PageHeader eyebrow="Finanzas" title="Reportes" description="Facturación, costos, gastos y ganancia del período, comparados con el período anterior de igual duración." />
      <PeriodFilter basePath="/finance" period={period} />

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Facturación" value={s.revenue} previous={p.revenue} hint={`${s.repairs_delivered} reparaciones entregadas + ventas`} />
        <Kpi label="Ganancia estimada" value={s.estimated_profit} previous={p.estimated_profit} hint="Facturación − materiales − gastos del negocio" />
        <Kpi label="Cobrado" value={s.collected} previous={p.collected} hint="Pagos recibidos, sin anulados" />
        <Kpi label="Gastos del negocio" value={s.operating_expenses} previous={p.operating_expenses} hint="Sin compras de repuestos ni gastos personales" lowerIsBetter />
      </div>
      <p className="-mt-3 mb-6 text-xs text-muted-foreground">Comparado con {prevLabel}.</p>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Evolución</CardTitle>
              <CardDescription>Por {period.bucket === "day" ? "día" : period.bucket === "week" ? "semana" : "mes"}. La facturación cuenta cada reparación una sola vez, al entregarse.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            <TrendChart data={trend} />
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Ver como tabla</summary>
              <div className="mt-2 max-h-80 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Período</TableHead>
                      <TableHead className="text-right">Facturación</TableHead>
                      <TableHead className="text-right">Materiales</TableHead>
                      <TableHead className="text-right">Gastos</TableHead>
                      <TableHead className="text-right">Ganancia</TableHead>
                      <TableHead className="text-right">Cobrado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trend.map((r) => (
                      <TableRow key={r.bucket}>
                        <TableCell>{r.label}</TableCell>
                        <TableCell className="text-right tabular">{formatMoney(r.revenue)}</TableCell>
                        <TableCell className="text-right tabular">{formatMoney(r.materials)}</TableCell>
                        <TableCell className="text-right tabular">{formatMoney(r.expenses)}</TableCell>
                        <TableCell className="text-right tabular">{formatMoney(r.profit)}</TableCell>
                        <TableCell className="text-right tabular">{formatMoney(r.collected)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </details>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Resultado del período</CardTitle>
              <CardDescription>Cómo se llega a la ganancia.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ProfitBreakdown s={s} />
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Cobrado por medio de pago</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList rows={b.collected_by_method.map((m) => ({ label: m.name, amount: m.amount, hint: `${formatNumber(m.payments)} pagos` }))} empty="Sin cobros en el período." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Gastos por categoría</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              rows={b.expenses_by_category.map((e) => ({
                label: EXPENSE_CATEGORY_LABELS[e.category as ExpenseCategory] ?? e.category,
                amount: e.amount,
                hint: e.scope === "personal" ? SCOPE_LABELS[e.scope as ExpenseScope] : undefined,
              }))}
              empty="Sin gastos en el período."
            />
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="gap-0 overflow-hidden pb-0">
          <CardHeader className="pb-4">
            <div>
              <CardTitle>Rentabilidad por tipo de servicio</CardTitle>
              <CardDescription>Reparaciones entregadas en el período, según el tipo de servicio cargado en la orden.</CardDescription>
            </div>
          </CardHeader>
          {b.by_service.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">Sin reparaciones entregadas en el período.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Servicio</TableHead>
                  <TableHead className="text-right">Órdenes</TableHead>
                  <TableHead className="text-right">Facturado</TableHead>
                  <TableHead className="text-right">Margen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {b.by_service.map((r) => (
                  <TableRow key={r.service_type}>
                    <TableCell>{r.service_type}</TableCell>
                    <TableCell className="text-right tabular">{formatNumber(r.orders)}</TableCell>
                    <TableCell className="text-right tabular">{formatMoney(r.revenue)}</TableCell>
                    <TableCell className="text-right tabular">
                      {formatMoney(r.profit)}
                      {r.revenue > 0 ? <span className="ml-1 text-xs text-muted-foreground">({Math.round((r.profit / r.revenue) * 100)} %)</span> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
        <Card className="gap-0 overflow-hidden pb-0">
          <CardHeader className="pb-4">
            <div>
              <CardTitle>Productos más usados</CardTitle>
              <CardDescription>Vendidos en mostrador o colocados en reparaciones entregadas.</CardDescription>
            </div>
          </CardHeader>
          {b.top_products.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">Sin productos de inventario en el período.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Producto</TableHead>
                  <TableHead className="text-right">Unidades</TableHead>
                  <TableHead className="text-right">Ingreso</TableHead>
                  <TableHead className="text-right">Margen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {b.top_products.map((r) => (
                  <TableRow key={r.name}>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="text-right tabular">{formatNumber(r.quantity)}</TableCell>
                    <TableCell className="text-right tabular">{formatMoney(r.revenue)}</TableCell>
                    <TableCell className="text-right tabular">{formatMoney(r.revenue - r.cost)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <div>
            <CardTitle>Exportar</CardTitle>
            <CardDescription>CSV para Excel o Google Sheets (separador &quot;;&quot; y coma decimal), con el período elegido.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {EXPORTS.map((e) => (
            <Button key={e.kind} asChild variant="outline">
              <a href={`/finance/export/${e.kind}?${qs}`}>
                <Download /> {e.label}
              </a>
            </Button>
          ))}
        </CardContent>
      </Card>
    </>
  );
}

function Kpi({ label, value, previous, hint, lowerIsBetter = false }: { label: string; value: number; previous: number; hint: string; lowerIsBetter?: boolean }) {
  const d = delta(value, previous);
  const up = d !== null && d > 0;
  const good = d === null || d === 0 ? null : lowerIsBetter ? !up : up;
  const Icon = d === null || d === 0 ? Minus : up ? ArrowUpRight : ArrowDownRight;
  return (
    <Card className="gap-2 px-5 py-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold tracking-tight tabular ${value < 0 ? "text-destructive" : ""}`}>{formatMoney(value)}</p>
      <p className={`flex items-center gap-1 text-xs ${good === null ? "text-muted-foreground" : good ? "text-success" : "text-warning"}`}>
        <Icon className="size-3.5" />
        {d === null ? "Sin datos del período anterior" : d === 0 ? "Igual que el período anterior" : `${d > 0 ? "+" : ""}${formatNumber(d, 1)} % vs. período anterior`}
      </p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </Card>
  );
}

/** Desglose de la ganancia en filas (facturación → materiales → gastos → ganancia). */
function ProfitBreakdown({ s }: { s: FinanceSummary }) {
  const rows = [
    { label: "Reparaciones entregadas", value: s.repairs_revenue },
    { label: "Ventas de mostrador", value: s.sales_revenue },
    { label: "Costo de materiales", value: -s.materials_cost },
    { label: "Gastos del negocio", value: -s.operating_expenses },
  ];
  return (
    <dl className="grid gap-2 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd className="tabular">
            {r.value < 0 ? "− " : ""}
            {formatMoney(Math.abs(r.value))}
          </dd>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t border-border pt-2 font-semibold">
        <dt>Ganancia estimada</dt>
        <dd className={`tabular ${s.estimated_profit < 0 ? "text-destructive" : ""}`}>{formatMoney(s.estimated_profit)}</dd>
      </div>
      <div className="mt-3 grid gap-1 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
        <p>
          Gastos personales y retiros: <span className="text-foreground tabular">{formatMoney(s.personal_expenses)}</span> (no restan de la ganancia).
        </p>
        <p>
          Saldo a cobrar de equipos entregados: <span className="text-foreground tabular">{formatMoney(s.receivable)}</span> (al día de hoy).
        </p>
      </div>
    </dl>
  );
}
