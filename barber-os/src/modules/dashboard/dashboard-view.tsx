import Link from "next/link";
import { Ban, CalendarCheck2, CalendarClock, Clock, Gauge, Receipt, ShieldAlert, Sparkles, UserPlus, UserRoundX, Users, Wallet } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LazyTrendChart } from "@/components/charts/lazy-trend-chart";
import { relativeChange, type DateRange } from "@/lib/dates";
import { formatDate, formatMoney, formatNumber, formatPercent, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RangeFilter } from "@/modules/dashboard/range-filter";
import type { UpcomingAppointment } from "@/server/dashboard";
import type { DashboardSummary, Tenant } from "@/types/domain";

const STATUS_LABEL = { pending: "Pendiente", confirmed: "Confirmado" } as const;

/** Presentación del panel: no consulta datos, solo los muestra. */
export function DashboardView({
  tenant,
  firstName,
  summary,
  upcoming,
  range,
  requestedMetric,
  denied,
}: {
  tenant: Pick<Tenant, "name" | "currency" | "timezone">;
  firstName?: string;
  summary: DashboardSummary;
  upcoming: UpcomingAppointment[];
  range: DateRange;
  requestedMetric?: string;
  denied?: boolean;
}) {
  const money = summary.can_view_money;
  const metric = money && requestedMetric !== "appointments" ? "revenue" : "appointments";
  const { range: cur, previous: prev, today, month } = summary;
  const cur$ = (v: number | null) => formatMoney(v, tenant.currency);
  const tz = tenant.timezone;

  const noActivity = cur.appointments + cur.cancelled === 0 && upcoming.length === 0 && !(cur.revenue ?? 0);
  const periodLabel =
    range.preset === "custom" || range.from !== range.to ? `${formatDate(range.from, tz)} – ${formatDate(range.to, tz)}` : formatDate(range.from, tz, { weekday: "long", day: "numeric", month: "long" });

  return (
    <div className="space-y-6">
      {denied ? (
        <p role="alert" className="flex items-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          <ShieldAlert className="size-4" /> No tenés permisos para acceder a esa sección.
        </p>
      ) : null}

      <PageHeader
        eyebrow={tenant.name}
        title={firstName ? `Hola, ${firstName}` : "Panel"}
        description={summary.scoped_to_own ? "Tus turnos y tu actividad." : "Lo que pasa hoy en tu barbería y cómo viene el período."}
        actions={<RangeFilter range={range} metric={metric} />}
      />

      <section aria-label="Hoy" className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        {money ? (
          <StatCard featured label="Facturación de hoy" value={cur$(today.revenue)} icon={Wallet} hint={today.tips ? `Incluye ${cur$(today.tips)} de propinas` : "Cobros registrados hoy"} />
        ) : (
          <StatCard featured label="Turnos de hoy" value={formatNumber(today.appointments)} icon={CalendarCheck2} hint="Sin contar cancelados" />
        )}
        {money ? <StatCard label="Turnos de hoy" value={formatNumber(today.appointments)} icon={CalendarCheck2} hint="Sin contar cancelados" /> : null}
        <StatCard label="Completados hoy" value={formatNumber(today.completed)} icon={Sparkles} hint={`${formatNumber(today.scheduled)} por atender`} />
        <StatCard label="Ocupación de hoy" value={formatPercent(today.occupancy)} icon={Gauge} hint={today.available_minutes ? "Sobre el horario cargado" : "Sin horarios cargados"} />
        {money ? null : <StatCard label="Por atender hoy" value={formatNumber(today.scheduled)} icon={Clock} />}
      </section>

      <section aria-label="Período">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium">Período</h2>
          <p className="truncate text-xs text-muted-foreground first-letter:uppercase">{periodLabel}</p>
        </div>
        <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
          {money ? (
            <>
              <StatCard label="Facturación" value={cur$(cur.revenue)} icon={Receipt} delta={{ ratio: relativeChange(cur.revenue, prev.revenue) }} />
              <StatCard label="Ingresos del mes" value={cur$(month.revenue)} icon={Wallet} hint="Del 1.º a hoy" />
              <StatCard label="Ticket promedio" value={cur$(cur.avg_ticket)} icon={Receipt} delta={{ ratio: relativeChange(cur.avg_ticket, prev.avg_ticket) }} />
            </>
          ) : null}
          <StatCard label="Turnos" value={formatNumber(cur.appointments)} icon={CalendarCheck2} delta={{ ratio: relativeChange(cur.appointments, prev.appointments) }} />
          <StatCard label="Ocupación" value={formatPercent(cur.occupancy)} icon={Gauge} delta={{ ratio: relativeChange(cur.occupancy, prev.occupancy) }} />
          <StatCard label="Cancelaciones" value={formatNumber(cur.cancelled)} icon={Ban} delta={{ ratio: relativeChange(cur.cancelled, prev.cancelled), inverse: true }} />
          <StatCard label="Ausencias" value={formatNumber(cur.no_show)} icon={UserRoundX} delta={{ ratio: relativeChange(cur.no_show, prev.no_show), inverse: true }} />
          <StatCard label="Clientes nuevos" value={formatNumber(cur.new_customers)} icon={UserPlus} delta={{ ratio: relativeChange(cur.new_customers, prev.new_customers) }} />
          {!summary.scoped_to_own ? <StatCard label="Barberos activos" value={formatNumber(cur.active_staff)} icon={Users} hint="Con ficha activa" /> : null}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card className="gap-4">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>{metric === "revenue" ? "Facturación por día" : "Turnos por día"}</CardTitle>
              <CardDescription>{metric === "revenue" ? "Cobros registrados, incluidas propinas." : "Turnos agendados, sin contar cancelados."}</CardDescription>
            </div>
            {money ? (
              <div className="inline-flex rounded-lg border border-border p-0.5 text-xs">
                {(["revenue", "appointments"] as const).map((m) => (
                  <Link
                    key={m}
                    href={`/dashboard?${new URLSearchParams({ ...(range.preset === "custom" ? { from: range.from, to: range.to } : { range: range.preset }), metric: m })}`}
                    className={cn("rounded-md px-2.5 py-1 text-muted-foreground hover:text-foreground", metric === m && "bg-secondary text-foreground")}
                  >
                    {m === "revenue" ? "$" : "Turnos"}
                  </Link>
                ))}
              </div>
            ) : null}
          </CardHeader>
          <CardContent>
            <div className="h-64">
              <LazyTrendChart
                kind={metric === "revenue" ? "money" : "count"}
                currency={tenant.currency}
                data={summary.series.map((d) => ({ date: d.date, value: metric === "revenue" ? (d.revenue ?? 0) : d.appointments }))}
              />
            </div>
          </CardContent>
        </Card>

        <Card className="gap-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="size-4 text-silver" /> Próximos clientes
            </CardTitle>
            <CardDescription>{summary.scoped_to_own ? "Tu agenda." : "Agenda de todo el equipo."}</CardDescription>
          </CardHeader>
          <CardContent>
            {upcoming.length === 0 ? (
              <EmptyState icon={CalendarClock} title="Sin turnos próximos" description="Cuando haya reservas confirmadas, vas a verlas acá." className="py-10" />
            ) : (
              <ul className="stagger divide-y divide-border">
                {upcoming.map((a) => (
                  <li key={a.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="w-14 shrink-0 text-center">
                      <p className="text-sm font-semibold tabular">{formatTime(a.starts_at, tz)}</p>
                      <p className="text-[11px] text-muted-foreground">{formatDate(a.starts_at, tz, { day: "numeric", month: "short" })}</p>
                    </div>
                    <span className="h-9 w-0.5 shrink-0 rounded-full" style={{ backgroundColor: a.color }} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{a.customer}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {a.service} · {a.employee}
                      </p>
                    </div>
                    <Badge variant={a.status === "confirmed" ? "secondary" : "warning"}>{STATUS_LABEL[a.status as keyof typeof STATUS_LABEL] ?? a.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {noActivity ? (
        <Card className="border-dashed p-6">
          <p className="font-medium">Tu barbería está lista</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Todavía no hay turnos ni cobros en este período. La agenda, los servicios, el equipo y las reservas online se habilitan en la próxima etapa de BARBER OS; mientras
            tanto podés completar los datos de la barbería e invitar a tu equipo desde{" "}
            <Link href="/settings" className="text-foreground underline underline-offset-2">
              Configuración
            </Link>
            .
          </p>
        </Card>
      ) : null}
    </div>
  );
}
