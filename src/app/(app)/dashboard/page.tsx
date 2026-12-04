import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Boxes,
  Lightbulb,
  Receipt,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BarList } from "@/components/charts/bar-list";
import { CashflowChart } from "@/components/charts/cashflow-chart";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodSelect } from "@/components/shared/period-select";
import { StatCard } from "@/components/shared/stat-card";
import { isPeriodPreset, monthKey, PERIOD_LABELS, resolvePeriod, daysBetween } from "@/lib/analytics/dates";
import { monthlySeries, pctChange, summarizePeriod } from "@/lib/analytics/kpis";
import { detectOpportunities } from "@/lib/analytics/opportunities";
import { productPerformance, stockAlerts } from "@/lib/analytics/products";
import { requireOrg } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { formatDateTime, formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { loadDataset } from "@/server/dataset";
import { getRecentActivity } from "@/server/activity";
import { GettingStarted } from "@/modules/dashboard/getting-started";

export const metadata: Metadata = { title: "Inicio" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const period = isPeriodPreset(sp.period) ? sp.period : "this_month";
  const ds = await loadDataset(ctx);
  const money = (n: number) => formatMoney(n, ds.currency);

  const isEmpty = ds.transactions.length === 0 && ds.products.length === 0 && ds.customers.length === 0;
  const firstName = ctx.profile?.full_name?.split(" ")[0];

  if (isEmpty) {
    return (
      <>
        <PageHeader eyebrow={ctx.org.name} title={`Hola${firstName ? `, ${firstName}` : ""} 👋`} description="Tu centro de inteligencia está listo. Cargá tus primeros datos para activar los indicadores." />
        <GettingStarted canManageProducts={can(ctx.role, "products:manage")} hasDemo={ctx.memberships.some((m) => m.org.is_demo)} />
      </>
    );
  }

  const { current, previous } = resolvePeriod(period, ds.today);
  const cur = summarizePeriod(ds.transactions, ds.sales, current);
  const prev = summarizePeriod(ds.transactions, ds.sales, previous);
  const series = monthlySeries(ds.transactions, ds.sales, monthKey(ds.today), 12);
  const days = daysBetween(current.from, current.to) + 1;
  const top = productPerformance(ds.saleItems, ds.sales, ds.products, current, days).slice(0, 6);
  const alerts = stockAlerts(ds.products);
  const opportunities = detectOpportunities(ds).filter((o) => o.severity === "high" || o.severity === "medium").slice(0, 4);
  const activity = await getRecentActivity(ctx, 8);
  const compareLabel = `vs. ${formatPeriodRange(previous.from, previous.to)}`;

  return (
    <>
      <PageHeader
        eyebrow={ctx.org.name}
        title={`Hola${firstName ? `, ${firstName}` : ""}`}
        description={`${PERIOD_LABELS[period]} · ${formatPeriodRange(current.from, current.to)}. Indicadores calculados con los datos registrados.`}
        actions={<PeriodSelect value={period} />}
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard accent label="Facturación" value={money(cur.revenue)} delta={pctChange(cur.revenue, prev.revenue)} hint={compareLabel} icon={Banknote} />
        <StatCard label="Ganancia neta" value={money(cur.net)} delta={pctChange(cur.net, prev.net)} hint={cur.netMargin !== null ? `Margen ${formatPercent(cur.netMargin)}` : compareLabel} icon={Wallet} />
        <StatCard label="Gastos" value={money(cur.expenses)} delta={pctChange(cur.expenses, prev.expenses)} inverse hint={compareLabel} icon={Receipt} />
        <StatCard label="Ventas" value={formatNumber(cur.salesCount)} delta={pctChange(cur.salesCount, prev.salesCount)} hint={cur.avgTicket !== null ? `Ticket prom. ${money(cur.avgTicket)}` : compareLabel} icon={ShoppingBag} />
      </section>

      <section className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Evolución de ingresos y egresos</CardTitle>
              <CardDescription>Últimos 12 meses</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/finance">
                Ver finanzas <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <CashflowChart data={series} currency={ds.currency} />
          </CardContent>
        </Card>

        <div className="grid gap-4">
          <StatCard label="Clientes activos" value={formatNumber(cur.activeCustomers)} delta={pctChange(cur.activeCustomers, prev.activeCustomers)} hint="con compras en el período" icon={Users} />
          <StatCard
            label="Margen bruto de ventas"
            value={cur.grossMargin !== null ? formatPercent(cur.grossMargin) : "—"}
            hint={`Ganancia bruta ${money(cur.grossProfit)}`}
            icon={TrendingUp}
          />
          <Card className="gap-3">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertTriangle className="size-4 text-warning" /> Alertas
              </CardTitle>
              <Badge variant={alerts.length + opportunities.length > 0 ? "warning" : "success"}>{alerts.length + opportunities.length}</Badge>
            </CardHeader>
            <CardContent className="grid gap-2">
              {alerts.length === 0 && opportunities.length === 0 ? (
                <p className="text-sm text-muted-foreground">Todo en orden. No hay alertas importantes.</p>
              ) : null}
              {alerts.slice(0, 3).map((a) => (
                <Link key={a.productId} href={`/inventory/${a.productId}`} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:border-warning/40">
                  <span className="flex min-w-0 items-center gap-2">
                    <Boxes className="size-4 shrink-0 text-warning" />
                    <span className="truncate">{a.name}</span>
                  </span>
                  <Badge variant={a.severity === "out" ? "destructive" : "warning"}>{a.severity === "out" ? "Agotado" : `${formatNumber(a.stock)} u.`}</Badge>
                </Link>
              ))}
              {opportunities.slice(0, 3).map((o) => (
                <Link key={o.id} href={o.href ?? "/opportunities"} className="flex items-start gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm transition-colors hover:border-primary/40">
                  <Lightbulb className={o.severity === "high" ? "mt-0.5 size-4 shrink-0 text-destructive" : "mt-0.5 size-4 shrink-0 text-warning"} />
                  <span className="line-clamp-2">{o.title}</span>
                </Link>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Productos más vendidos</CardTitle>
              <CardDescription>Por ingresos en el período</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/inventory">
                Inventario <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <BarList
              items={top.map((p) => ({
                key: p.productId,
                label: p.name,
                value: p.revenue,
                hint: `${formatNumber(p.units)} u. · margen ${formatPercent(p.marginPct)}`,
              }))}
              format={money}
              emptyText="No hubo ventas de productos en este período."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Actividad reciente</CardTitle>
              <CardDescription>Últimos movimientos registrados</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {activity.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Sin actividad todavía.</p>
            ) : (
              <ul className="grid gap-3">
                {activity.map((a) => (
                  <li key={a.id} className="flex items-start gap-3 text-sm">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{a.text}</span>
                      <span className="text-xs text-muted-foreground">{formatDateTime(a.at)}</span>
                    </span>
                    {a.amount !== null ? <span className="shrink-0 font-medium tabular">{money(a.amount)}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      <Card className="mt-4 flex-row items-center justify-between gap-4 px-5">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Sparkles className="size-5" />
          </span>
          <div>
            <p className="font-medium">¿Querés entender estos números?</p>
            <p className="text-sm text-muted-foreground">Preguntale a NEXUS AI, por ejemplo: “¿Por qué cambió mi ganancia este mes?”</p>
          </div>
        </div>
        <Button asChild>
          <Link href="/ai">
            Preguntar <ArrowRight />
          </Link>
        </Button>
      </Card>
    </>
  );
}

function formatPeriodRange(from: string, to: string) {
  const f = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" });
  const d = (s: string) => new Date(`${s}T12:00:00`);
  return `${f.format(d(from))} – ${f.format(d(to))}`;
}
