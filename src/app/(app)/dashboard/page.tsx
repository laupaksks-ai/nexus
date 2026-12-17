import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Banknote, CalendarClock, PackageX, Receipt, ShoppingCart, TrendingUp, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HourlyChart, SalesChart } from "@/components/charts/lazy";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { addDays, diffDays, relativeDay, resolveRange } from "@/lib/dates";
import { delta, formatDate, formatDateTime, formatMoney, formatNumber, formatPercent, formatQty } from "@/lib/format";
import { PAYMENT_KIND_LABELS, STOCK_MOVEMENT_LABELS } from "@/lib/labels";
import { getInventoryOverview, getOpenCash, getSalesReport, orgToday } from "@/server/reports";
import type { ProductUnit, StockMovementType } from "@/types/domain";

export const metadata: Metadata = { title: "Dashboard" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const ctx = await requireOrg("dashboard:view");
  const sp = await searchParams;
  const today = orgToday(ctx);
  const range = resolveRange({ period: one(sp.period), from: one(sp.from), to: one(sp.to) }, today);
  const showFinance = can(ctx, "finance:view");

  const [report, previous, inventory, openCash, movements] = await Promise.all([
    getSalesReport(ctx, range.from, range.to),
    getSalesReport(ctx, range.prevFrom, range.prevTo),
    getInventoryOverview(ctx, 6),
    can(ctx, "cash:operate") || can(ctx, "cash:history") ? getOpenCash(ctx) : Promise.resolve(null),
    ctx.supabase
      .from("stock_movements")
      .select("id, type, quantity, created_at, products(name, unit)")
      .eq("org_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const margin = report.sales_total > 0 ? (report.gross_profit / report.sales_total) * 100 : null;
  const operating = report.gross_profit - report.operating_expense_total;
  const prevOperating = previous.gross_profit - previous.operating_expense_total;
  const cashInDrawer = openCash?.reduce((s, c) => s + c.expected, 0) ?? null;
  const multiDay = range.from !== range.to;

  // Serie diaria completa (los días sin ventas también cuentan como cero).
  const byDay = new Map(report.by_day.map((d) => [d.date, d]));
  const days = multiDay
    ? Array.from({ length: diffDays(range.to, range.from) + 1 }, (_, i) => {
        const date = addDays(range.from, i);
        return byDay.get(date) ?? { date, total: 0, count: 0, profit: 0 };
      })
    : [];
  const methodTotal = report.by_method.reduce((s, m) => s + m.total, 0);
  const recent = (movements.data ?? []) as unknown as {
    id: number;
    type: StockMovementType;
    quantity: number;
    created_at: string;
    products: { name: string; unit: ProductUnit } | null;
  }[];
  const firstName = ctx.profile?.full_name?.split(" ")[0];

  return (
    <div className="grid gap-4">
      <PageHeader
        eyebrow={formatDate(today)}
        title={firstName ? `Hola, ${firstName}` : "Dashboard"}
        description={`${range.label}${multiDay ? ` · ${formatDate(range.from)} al ${formatDate(range.to)}` : ""} — comparado con ${formatDate(range.prevFrom)}${range.prevFrom !== range.prevTo ? ` al ${formatDate(range.prevTo)}` : ""}.`}
        actions={
          <>
            <PeriodFilter basePath="/dashboard" range={range} />
            {can(ctx, "pos:sell") ? (
              <Button asChild>
                <Link href="/pos">
                  <ShoppingCart /> Nueva venta
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Facturación"
          value={formatMoney(report.sales_total, { compact: true })}
          change={delta(report.sales_total, previous.sales_total)}
          icon={Receipt}
          href="/sales"
          accent
        />
        <StatCard
          label="Ganancia bruta"
          value={formatMoney(report.gross_profit, { compact: true })}
          change={delta(report.gross_profit, previous.gross_profit)}
          hint={margin !== null ? `Margen ${formatPercent(margin)}` : undefined}
          tone={report.gross_profit > 0 ? "success" : "default"}
          icon={TrendingUp}
        />
        <StatCard
          label="Ventas"
          value={formatNumber(report.sales_count, 0)}
          change={delta(report.sales_count, previous.sales_count)}
          hint={report.sales_count ? `Ticket prom. ${formatMoney(report.avg_ticket, { compact: true })}` : undefined}
          icon={ShoppingCart}
        />
        {openCash ? (
          <StatCard
            label="Efectivo en caja"
            value={openCash.length ? formatMoney(cashInDrawer, { compact: true }) : "Caja cerrada"}
            hint={openCash.length ? `${openCash.map((c) => c.register).join(", ")} · ahora` : "Abrila para empezar a vender"}
            tone={openCash.length ? "default" : "warning"}
            icon={Wallet}
            href="/cash"
          />
        ) : (
          <StatCard label="Unidades vendidas" value={formatNumber(report.items_sold)} change={delta(report.items_sold, previous.items_sold)} icon={Banknote} />
        )}
      </div>

      {showFinance ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard
            label="Resultado operativo"
            value={formatMoney(operating, { compact: true })}
            change={delta(operating, prevOperating)}
            hint="Ganancia bruta − gastos"
            tone={operating > 0 ? "success" : operating < 0 ? "danger" : "default"}
            href="/finance"
          />
          <StatCard
            label="Gastos operativos"
            value={formatMoney(report.operating_expense_total, { compact: true })}
            change={delta(report.operating_expense_total, previous.operating_expense_total)}
            hint="Sin contar compras de mercadería"
            href="/finance"
          />
          <StatCard label="Descuentos" value={formatMoney(report.discount_total, { compact: true })} hint={`${formatNumber(report.items_sold)} unidades vendidas`} />
          <StatCard
            label="Ventas anuladas"
            value={formatNumber(report.cancelled_count, 0)}
            tone={report.cancelled_count ? "warning" : "default"}
            hint="Quedan registradas con motivo"
            href="/sales?status=cancelled"
          />
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>{multiDay ? "Ventas por día" : "Ventas por hora"}</CardTitle>
              <CardDescription>{multiDay ? "Barras: facturación · línea: ganancia bruta." : "Facturación de cada hora del día."}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {report.sales_count === 0 ? (
              <EmptyState
                icon={Receipt}
                title="Todavía no hay ventas en este período"
                description="Cuando registres ventas en el punto de venta, vas a ver acá la evolución."
                action={
                  can(ctx, "pos:sell") ? (
                    <Button asChild size="sm">
                      <Link href="/pos">Ir al punto de venta</Link>
                    </Button>
                  ) : undefined
                }
              />
            ) : multiDay ? (
              <SalesChart data={days} />
            ) : (
              <HourlyChart data={report.by_hour} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Medios de pago</CardTitle>
              <CardDescription>Cómo te pagaron en el período.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {report.by_method.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin cobros en el período.</p>
            ) : (
              <ul className="grid gap-3">
                {report.by_method.map((m) => {
                  const pct = methodTotal ? (m.total / methodTotal) * 100 : 0;
                  return (
                    <li key={m.name} className="grid gap-1.5 text-sm">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate">
                          {m.name} <span className="text-xs text-muted-foreground">· {PAYMENT_KIND_LABELS[m.kind]}</span>
                        </span>
                        <span className="tabular font-medium">{formatMoney(m.total)}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
                        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {formatPercent(pct)} · {m.count} {m.count === 1 ? "cobro" : "cobros"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Más vendidos</CardTitle>
              <CardDescription>Por facturación en el período.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {report.top_products.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin ventas de productos en el período.</p>
            ) : (
              <ol className="grid gap-2 text-sm">
                {report.top_products.slice(0, 8).map((p, i) => (
                  <li key={p.id} className="flex items-center gap-3">
                    <span className="w-4 text-right text-xs text-muted-foreground tabular">{i + 1}</span>
                    <Link href={`/products/${p.id}`} className="min-w-0 flex-1 truncate hover:underline">
                      {p.name}
                    </Link>
                    <span className="text-xs text-muted-foreground tabular">{formatNumber(p.quantity)} u.</span>
                    <span className="w-24 text-right font-medium tabular">{formatMoney(p.total, { compact: true })}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex w-full items-start justify-between gap-2">
              <div>
                <CardTitle>Stock bajo</CardTitle>
                <CardDescription>
                  {inventory.out_of_stock_count} sin stock · {inventory.low_stock_count} por debajo del mínimo
                </CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href="/inventory?tab=low">Ver todo</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {inventory.low_stock.length === 0 ? (
              <EmptyState icon={PackageX} title="Todo en orden" description="Ningún producto está por debajo de su stock mínimo." />
            ) : (
              <ul className="grid gap-2 text-sm">
                {inventory.low_stock.map((p) => (
                  <li key={p.id} className="flex items-center gap-2">
                    <Link href={`/products/${p.id}`} className="min-w-0 flex-1 truncate hover:underline">
                      {p.name}
                    </Link>
                    <Badge variant={p.stock <= 0 ? "destructive" : "warning"}>{p.stock <= 0 ? "Sin stock" : formatQty(p.stock, p.unit)}</Badge>
                    <span className="w-16 text-right text-xs text-muted-foreground tabular">mín. {formatNumber(p.min_stock)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex w-full items-start justify-between gap-2">
              <div>
                <CardTitle>Vencimientos</CardTitle>
                <CardDescription>Lotes vencidos o que vencen en {inventory.expiry_warning_days} días.</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link href="/inventory?tab=expiry">Ver todo</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {inventory.expiring.length === 0 ? (
              <EmptyState icon={CalendarClock} title="Sin vencimientos próximos" description="Cargá la fecha de vencimiento al ingresar mercadería para que aparezca acá." />
            ) : (
              <ul className="grid gap-2 text-sm">
                {inventory.expiring.map((l) => (
                  <li key={l.lot_id} className="flex items-center gap-2">
                    <Link href={`/products/${l.id}`} className="min-w-0 flex-1 truncate hover:underline">
                      {l.name}
                    </Link>
                    <span className="text-xs text-muted-foreground tabular">{formatQty(l.quantity, l.unit)}</span>
                    <Badge variant={l.days_left < 0 ? "destructive" : l.days_left <= 3 ? "warning" : "secondary"}>
                      {l.days_left < 0 ? "Vencido" : relativeDay(l.expires_on, today)}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex w-full items-start justify-between gap-2">
            <div>
              <CardTitle>Últimos movimientos de stock</CardTitle>
              <CardDescription>Ventas, ingresos, ajustes y pérdidas, en orden.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/inventory?tab=movements">Historial</Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <EmptyState icon={AlertTriangle} title="Sin movimientos todavía" description="Cargá productos y su stock inicial para empezar." />
          ) : (
            <ul className="divide-y divide-border text-sm">
              {recent.map((m) => {
                const meta = STOCK_MOVEMENT_LABELS[m.type];
                const qty = Number(m.quantity);
                return (
                  <li key={m.id} className="flex items-center gap-3 py-2">
                    <span className="w-28 shrink-0 text-xs text-muted-foreground tabular">{formatDateTime(m.created_at)}</span>
                    <span className="min-w-0 flex-1 truncate">{m.products?.name ?? "Producto"}</span>
                    <Badge variant={meta.tone === "in" ? "success" : meta.tone === "out" ? "secondary" : "outline"}>{meta.label}</Badge>
                    <span className={`w-20 text-right font-medium tabular ${qty > 0 ? "text-success" : ""}`}>
                      {qty > 0 ? "+" : ""}
                      {formatQty(qty, m.products?.unit)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
