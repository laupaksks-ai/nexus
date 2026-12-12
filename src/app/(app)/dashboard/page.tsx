import Link from "next/link";
import type { Metadata } from "next";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Bug,
  CalendarClock,
  ClipboardCheck,
  HeartPulse,
  PawPrint,
  ShieldAlert,
  Siren,
  Sparkles,
  Syringe,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BarList } from "@/components/charts/bar-list";
import { ActivityChart } from "@/components/charts/lazy";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { addDays, relativeDue, todayIn } from "@/lib/dates";
import { formatDate, formatNumber } from "@/lib/format";
import { ALERT_SEVERITY, HEALTH_STATUS, INCIDENT_STATUS, SEVERITY, TASK_KIND } from "@/lib/labels";
import { alertHref } from "@/lib/links";
import { cn } from "@/lib/utils";
import { getDashboardSummary } from "@/server/dashboard";
import { getOpenAlerts } from "@/server/lookups";
import { CreateDemoButton } from "@/modules/demo/create-demo-button";
import type { HealthStatus, Incident, Task } from "@/types/domain";

export const metadata: Metadata = { title: "Panel" };

export default async function DashboardPage() {
  const ctx = await requireOrg();
  const today = todayIn(ctx.org.timezone);
  const n = (v: number) => formatNumber(v, 0);

  const [summary, alerts, upcomingRes, incidentsRes] = await Promise.all([
    getDashboardSummary(ctx, today),
    getOpenAlerts(ctx, 6),
    ctx.supabase
      .from("tasks")
      .select("id, kind, title, due_date, priority, animal_id, animals(code, name)")
      .eq("org_id", ctx.org.id)
      .eq("status", "pending")
      .lte("due_date", addDays(today, 14))
      .order("due_date")
      .limit(8),
    ctx.supabase
      .from("incidents")
      .select("id, code, title, severity, status, suspected_outbreak, occurred_at, animals(code, name)")
      .eq("org_id", ctx.org.id)
      .in("status", ["open", "monitoring"])
      .order("occurred_at", { ascending: false })
      .limit(5),
  ]);
  const firstName = ctx.profile?.full_name?.split(" ")[0];
  const canWrite = can(ctx.role, "records:create");

  if (summary.animals_registered === 0) {
    return (
      <>
        <PageHeader eyebrow={ctx.org.name} title={`Hola${firstName ? `, ${firstName}` : ""}`} description="Tu centro de inteligencia sanitaria está listo." />
        <EmptyState
          icon={PawPrint}
          title="Todavía no hay animales registrados"
          description="Cargá tus establecimientos y animales para activar el panel, las alertas y el calendario sanitario. También podés explorar VETGUARD con una organización de demostración con datos ficticios."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {can(ctx.role, "animals:write") ? (
                <Button asChild>
                  <Link href="/animals/new">Registrar el primer animal</Link>
                </Button>
              ) : null}
              {can(ctx.role, "establishments:manage") ? (
                <Button asChild variant="outline">
                  <Link href="/establishments">Cargar establecimientos</Link>
                </Button>
              ) : null}
              {!ctx.memberships.some((m) => m.org.is_demo) ? <CreateDemoButton /> : null}
            </div>
          }
        />
      </>
    );
  }

  const alertTotal = Object.values(summary.alerts).reduce((s, v) => s + (v ?? 0), 0);
  const tasks = (upcomingRes.data ?? []) as unknown as (Pick<Task, "id" | "kind" | "title" | "due_date" | "priority" | "animal_id"> & {
    animals: { code: string; name: string | null } | null;
  })[];
  const incidents = (incidentsRes.data ?? []) as unknown as (Pick<Incident, "id" | "code" | "title" | "severity" | "status" | "suspected_outbreak" | "occurred_at"> & {
    animals: { code: string; name: string | null } | null;
  })[];
  const statusItems = (Object.keys(HEALTH_STATUS) as HealthStatus[])
    .filter((s) => (summary.by_status[s] ?? 0) > 0)
    .map((s) => ({ key: s, label: HEALTH_STATUS[s].label, value: summary.by_status[s] ?? 0 }));
  const healthyPct = summary.animals_total ? Math.round(((summary.by_status.healthy ?? 0) / summary.animals_total) * 100) : 0;

  return (
    <>
      <PageHeader
        eyebrow={ctx.org.name}
        title={`Hola${firstName ? `, ${firstName}` : ""}`}
        description={`Resumen sanitario al ${formatDate(today, "long")}.`}
        actions={
          canWrite ? (
            <>
              <Button asChild variant="outline">
                <Link href="/intelligence">
                  <Sparkles /> Consultar Intelligence
                </Link>
              </Button>
              <Button asChild>
                <Link href="/inspections/new">
                  <ClipboardCheck /> Nueva inspección
                </Link>
              </Button>
            </>
          ) : null
        }
      />

      {summary.outbreaks_suspected > 0 || (summary.alerts.critical ?? 0) > 0 ? (
        <div role="alert" className="animate-fade-up mb-4 flex flex-col gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm sm:flex-row sm:items-center">
          <span className="relative flex size-5 shrink-0 items-center justify-center text-destructive">
            <span className="vg-live absolute inset-0.5 rounded-full opacity-40" aria-hidden />
            <Siren className="relative size-5" />
          </span>
          <p className="flex-1">
            {summary.outbreaks_suspected > 0 ? (
              <>
                <strong>
                  {summary.outbreaks_suspected} sospecha{summary.outbreaks_suspected === 1 ? "" : "s"} de brote activa{summary.outbreaks_suspected === 1 ? "" : "s"}.
                </strong>{" "}
              </>
            ) : null}
            {(summary.alerts.critical ?? 0) > 0 ? <>{summary.alerts.critical} alerta(s) crítica(s) sin resolver. </> : null}
            Ante signos graves, priorizá la evaluación veterinaria presencial.
          </p>
          <Button asChild size="sm" variant="destructive">
            <Link href="/alerts?severity=critical">Ver alertas críticas</Link>
          </Button>
        </div>
      ) : null}

      <section aria-label="Indicadores" className="stagger grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Animales activos" value={n(summary.animals_total)} icon={PawPrint} hint={`${summary.by_species.length} especies`} href="/animals" accent />
        <StatCard label="En seguimiento" value={n(summary.follow_up)} icon={HeartPulse} hint="Observación, signos, tratamiento o aislamiento" href="/animals?status=follow_up" tone={summary.follow_up ? "warning" : "default"} />
        <StatCard label="Casos activos" value={n(summary.incidents_active)} icon={ShieldAlert} hint={`${summary.incidents_critical} de severidad alta o crítica`} href="/incidents" tone={summary.incidents_critical ? "danger" : "default"} />
        <StatCard label="Alertas pendientes" value={n(alertTotal)} icon={BellRing} hint={`${summary.alerts.critical ?? 0} críticas · ${summary.alerts.high ?? 0} altas`} href="/alerts" tone={(summary.alerts.critical ?? 0) > 0 ? "danger" : alertTotal ? "warning" : "default"} />
        <StatCard label="Inspecciones (30 días)" value={n(summary.inspections_30d)} icon={ClipboardCheck} hint={`${summary.inspections_month} en el mes`} href="/inspections" />
        <StatCard label="Vacunaciones próximas" value={n(summary.vaccinations_upcoming)} icon={Syringe} hint={summary.vaccinations_overdue ? `${summary.vaccinations_overdue} vencidas` : "Próximos 30 días"} href="/calendar?kind=vaccination" tone={summary.vaccinations_overdue ? "warning" : "default"} />
        <StatCard label="Desparasitaciones" value={n(summary.dewormings_pending)} icon={Bug} hint="Pendientes o en los próximos 30 días" href="/calendar?kind=deworming" />
        <StatCard label="Tareas vencidas" value={n(summary.tasks_overdue)} icon={CalendarClock} hint={`${summary.tasks_today} para hoy`} href="/calendar?view=overdue" tone={summary.tasks_overdue ? "danger" : "success"} />
        <StatCard label="Sin novedades" value={`${healthyPct}%`} icon={HeartPulse} hint="De los animales activos" tone="success" />
        <StatCard label="Sospechas de brote" value={n(summary.outbreaks_suspected)} icon={AlertTriangle} hint="Casos activos marcados" href="/incidents?outbreak=1" tone={summary.outbreaks_suspected ? "danger" : "default"} />
      </section>

      <div className="stagger mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Actividad sanitaria</CardTitle>
              <CardDescription>Inspecciones realizadas y casos registrados por semana (últimas 12 semanas).</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/statistics">
                Estadísticas <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            <ActivityChart data={summary.activity} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Centro de alertas</CardTitle>
              <CardDescription>Lo más urgente primero.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/alerts">
                Todas <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {alerts.items.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No hay alertas pendientes.</p>
            ) : (
              <ul className="stagger grid gap-2">
                {alerts.items.map((a) => (
                  <li key={a.id}>
                    <Link href={alertHref(a)} className="pressable flex items-start gap-3 rounded-lg border border-border/60 p-2.5 text-sm hover:border-primary/40 hover:bg-accent/40">
                      <Badge variant={ALERT_SEVERITY[a.severity].variant} className="mt-0.5 shrink-0">
                        {ALERT_SEVERITY[a.severity].label}
                      </Badge>
                      <span className="min-w-0">
                        <span className="line-clamp-2">{a.title}</span>
                        {a.due_date ? <span className="text-xs text-muted-foreground">{relativeDue(a.due_date, today)}</span> : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Animales por especie</CardTitle>
              <CardDescription>Activos (sin bajas ni fallecidos).</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <BarList items={summary.by_species.map((s) => ({ key: s.species_id, label: s.name, value: s.count }))} format={n} emptyText="Sin animales activos." />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Estado sanitario</CardTitle>
              <CardDescription>Distribución de todos los animales registrados.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <BarList items={statusItems} format={n} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Próximas tareas</CardTitle>
              <CardDescription>Vencidas y de los próximos 14 días.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/calendar">
                Calendario <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {tasks.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Sin tareas pendientes próximas.</p>
            ) : (
              <ul className="stagger divide-y divide-border">
                {tasks.map((t) => {
                  const overdue = t.due_date < today;
                  return (
                    <li key={t.id} className="flex items-center gap-3 py-2 text-sm">
                      <span className={cn("w-20 shrink-0 text-xs tabular", overdue ? "font-medium text-destructive" : "text-muted-foreground")}>{relativeDue(t.due_date, today)}</span>
                      <Link href={`/calendar?date=${t.due_date}&task=${t.id}`} className="min-w-0 flex-1 truncate hover:text-primary">
                        {t.title}
                      </Link>
                      <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{TASK_KIND[t.kind]}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader>
            <div>
              <CardTitle>Casos activos</CardTitle>
              <CardDescription>Incidentes abiertos o en seguimiento.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/incidents">
                Ver todos <ArrowRight />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No hay casos activos.</p>
            ) : (
              <ul className="stagger divide-y divide-border">
                {incidents.map((i) => (
                  <li key={i.id}>
                    <Link href={`/incidents/${i.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm hover:text-primary">
                      <span className="font-mono text-xs text-muted-foreground">{i.code}</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{i.title}</span>
                      {i.animals ? <span className="text-xs text-muted-foreground">{i.animals.name ?? i.animals.code}</span> : null}
                      {i.suspected_outbreak ? <Badge variant="destructive">Sospecha de brote</Badge> : null}
                      <Badge variant={SEVERITY[i.severity].variant}>{SEVERITY[i.severity].label}</Badge>
                      <Badge variant={INCIDENT_STATUS[i.status].variant}>{INCIDENT_STATUS[i.status].label}</Badge>
                      <span className="text-xs text-muted-foreground">{formatDate(i.occurred_at)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
