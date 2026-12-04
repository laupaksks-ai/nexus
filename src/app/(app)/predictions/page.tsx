import Link from "next/link";
import type { Metadata } from "next";
import { Info, Lock, ShieldAlert, ShieldCheck, TrendingUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ForecastChart } from "@/components/charts/forecast-chart";
import { SERIES } from "@/components/charts/palette";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { addMonths, monthKey } from "@/lib/analytics/dates";
import { forecastSeries, liquidityProjection, type Forecast } from "@/lib/analytics/forecast";
import { monthlySeries } from "@/lib/analytics/kpis";
import { requireOrg } from "@/lib/auth/session";
import { formatMoney, formatMonth, formatPercent } from "@/lib/format";
import { planHasFeature } from "@/server/plans";
import { loadDataset } from "@/server/dataset";

export const metadata: Metadata = { title: "Predicciones" };

export default async function PredictionsPage({ searchParams }: PageProps<"/predictions">) {
  const ctx = await requireOrg();
  const sp = await searchParams;

  if (!(await planHasFeature(ctx, "predictions"))) {
    return (
      <>
        <PageHeader title="Predicciones" description="Estimaciones de ingresos, gastos y liquidez basadas en tu historial." />
        <EmptyState
          icon={Lock}
          title="Disponible en los planes Pro, Business y Enterprise"
          description="Mejorá tu plan para proyectar ingresos, gastos y detectar posibles problemas de liquidez."
          action={
            ctx.role === "owner" ? (
              <Button asChild>
                <Link href="/settings/billing">Ver planes</Link>
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">Pedile al propietario de la empresa que mejore el plan.</p>
            )
          }
        />
      </>
    );
  }

  const horizon = [3, 6, 12].includes(Number(sp.h)) ? Number(sp.h) : 3;
  const cashRaw = typeof sp.cash === "string" && sp.cash.trim() !== "" ? Number(sp.cash) : null;
  const cash = cashRaw !== null && Number.isFinite(cashRaw) ? cashRaw : null;

  const ds = await loadDataset(ctx);
  // Only complete months feed the models; the current month is partial.
  const lastComplete = addMonths(monthKey(ds.today), -1);
  const series = monthlySeries(ds.transactions, ds.sales, lastComplete, 36);
  const income = forecastSeries(series.map((p) => ({ month: p.month, value: p.income })), horizon);
  const expenses = forecastSeries(series.map((p) => ({ month: p.month, value: p.expenses })), horizon);
  const money = (n: number) => formatMoney(n, ctx.org.currency);
  const liquidity = income.ok && expenses.ok ? liquidityProjection(income, expenses, cash) : null;

  return (
    <>
      <PageHeader
        title="Predicciones"
        description="Estimaciones estadísticas basadas en tu historial de meses completos. No son garantías."
        actions={
          <form action="/predictions" className="flex items-center gap-2">
            {cash !== null ? <input type="hidden" name="cash" value={cash} /> : null}
            {[3, 6, 12].map((h) => (
              <Button key={h} type="submit" name="h" value={h} variant={h === horizon ? "secondary" : "ghost"} size="sm">
                {h} meses
              </Button>
            ))}
          </form>
        }
      />

      <Card className="mb-4 flex-row items-start gap-3 border-info/30 bg-info/5 px-5 py-4">
        <Info className="mt-0.5 size-5 shrink-0 text-info" />
        <p className="text-sm text-muted-foreground">
          <span className="font-medium text-foreground">Estas cifras son estimaciones.</span> Se calculan proyectando la tendencia de tus meses completos (y la estacionalidad si hay 24+ meses).
          No anticipan inflación, cambios de precios, nuevos clientes ni eventos externos. Usalas como referencia para planificar, no como certeza.
        </p>
      </Card>

      {!income.ok ? (
        <EmptyState icon={TrendingUp} title="Todavía no hay suficiente historial" description={income.reason} />
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            <ForecastCard title="Ingresos estimados" forecast={income} currency={ctx.org.currency} color={SERIES[1]} name="Ingresos" />
            {expenses.ok ? (
              <ForecastCard title="Gastos proyectados" forecast={expenses} currency={ctx.org.currency} color={SERIES[2]} name="Gastos" />
            ) : (
              <EmptyState icon={TrendingUp} title="Gastos: historial insuficiente" description={expenses.reason} />
            )}
          </div>

          {liquidity ? (
            <Card className="mt-4">
              <CardHeader>
                <div>
                  <CardTitle className="flex items-center gap-2">
                    {liquidity.risk === "none" ? <ShieldCheck className="size-4 text-success" /> : <ShieldAlert className={`size-4 ${liquidity.risk === "high" ? "text-destructive" : "text-warning"}`} />}
                    Análisis de liquidez
                  </CardTitle>
                  <CardDescription>Ingresos estimados menos gastos proyectados. Escenario pesimista: ingresos bajos y gastos altos del rango.</CardDescription>
                </div>
                <Badge variant={liquidity.risk === "none" ? "success" : liquidity.risk === "high" ? "destructive" : "warning"}>
                  {liquidity.risk === "none" ? "Sin riesgo detectado" : liquidity.risk === "high" ? "Riesgo alto" : "A vigilar"}
                </Badge>
              </CardHeader>
              <CardContent className="grid gap-4">
                <ul className="grid gap-1 text-sm">
                  {liquidity.messages.map((m) => (
                    <li key={m}>• {m}</li>
                  ))}
                </ul>
                <form action="/predictions" className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="h" value={horizon} />
                  <label className="grid gap-1 text-xs text-muted-foreground">
                    Saldo de caja actual (opcional)
                    <Input name="cash" type="number" step="0.01" defaultValue={cash ?? ""} placeholder="Ej.: 1500000" className="w-56" />
                  </label>
                  <Button type="submit" variant="secondary">
                    Proyectar saldo
                  </Button>
                </form>
              </CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Mes</TableHead>
                    <TableHead className="text-right">Ingresos est.</TableHead>
                    <TableHead className="text-right">Gastos est.</TableHead>
                    <TableHead className="text-right">Resultado</TableHead>
                    <TableHead className="text-right">Pesimista</TableHead>
                    {cash !== null ? <TableHead className="pr-5 text-right">Saldo proyectado</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {liquidity.months.map((m) => (
                    <TableRow key={m.month}>
                      <TableCell className="pl-5 capitalize">{formatMonth(m.month)}</TableCell>
                      <TableCell className="text-right tabular">{money(m.income)}</TableCell>
                      <TableCell className="text-right tabular">{money(m.expenses)}</TableCell>
                      <TableCell className={`text-right font-medium tabular ${m.net < 0 ? "text-destructive" : "text-success"}`}>{money(m.net)}</TableCell>
                      <TableCell className={`text-right tabular ${m.pessimisticNet < 0 ? "text-destructive" : "text-muted-foreground"}`}>{money(m.pessimisticNet)}</TableCell>
                      {cash !== null ? (
                        <TableCell className={`pr-5 text-right font-medium tabular ${m.balance !== null && m.balance < 0 ? "text-destructive" : ""}`}>
                          {m.balance !== null ? money(m.balance) : "—"}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : null}
        </>
      )}
    </>
  );
}

function ForecastCard({ title, forecast, currency, color, name }: { title: string; forecast: Forecast; currency: string; color: string; name: string }) {
  const money = (n: number) => formatMoney(n, currency);
  const first = forecast.points[0];
  const lastActual = forecast.history[forecast.history.length - 1]?.value ?? 0;
  const change = lastActual > 0 ? (first.value - lastActual) / lastActual : null;
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{forecast.methodLabel}</CardDescription>
        </div>
        <Badge variant={forecast.confidence === "alta" ? "success" : forecast.confidence === "media" ? "info" : "warning"}>Confianza {forecast.confidence}</Badge>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-2xl font-semibold tabular">{money(first.value)}</span>
          <span className="text-sm text-muted-foreground">
            estimado para {formatMonth(first.month)} · rango {money(first.low)} – {money(first.high)}
          </span>
          {change !== null ? <span className="text-xs text-muted-foreground">({formatPercent(change)} vs. último mes completo)</span> : null}
        </div>
        <ForecastChart history={forecast.history.slice(-12)} points={forecast.points} currency={currency} color={color} name={name} />
        <details className="rounded-lg border border-border/70 bg-background/40 p-3 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-medium text-foreground">Metodología y limitaciones</summary>
          <ul className="mt-2 grid gap-1">
            <li>Tendencia: {money(forecast.slopePerMonth)} por mes · R² {forecast.r2.toFixed(2)} · {forecast.n} meses analizados.</li>
            {forecast.limitations.map((l) => (
              <li key={l}>• {l}</li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}
