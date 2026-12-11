import Link from "next/link";
import type { Metadata } from "next";
import { BellOff, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate, formatDateTime } from "@/lib/format";
import { ALERT_SEVERITY, ALERT_STATUS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { AlertManageDialog, AlertQuickActions, ManualAlertDialog, RefreshAlertsButton } from "@/modules/alerts/alert-controls";
import { getEstablishments, getMembers, memberName } from "@/server/lookups";
import type { Alert, AlertSeverity } from "@/types/domain";

export const metadata: Metadata = { title: "Alertas" };

type Row = Alert & { animals: { id: string; code: string; name: string | null } | null; establishments: { id: string; name: string } | null };

const BORDER: Record<AlertSeverity, string> = {
  critical: "border-l-destructive",
  high: "border-l-amber-400",
  moderate: "border-l-sky-400",
  info: "border-l-slate-500",
};

export default async function AlertsPage({ searchParams }: PageProps<"/alerts">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const f = {
    status: ["active", "resolved", "dismissed", "all"].includes(str("status")) ? str("status") : "active",
    severity: str("severity") in ALERT_SEVERITY ? (str("severity") as AlertSeverity) : "",
    mine: str("mine") === "1" ? "1" : "",
    origin: ["manual", "rules"].includes(str("origin")) ? str("origin") : "",
  };
  let q = ctx.supabase.from("alerts").select("*, animals(id, code, name), establishments(id, name)").eq("org_id", ctx.org.id);
  if (f.status === "active") q = q.in("status", ["open", "acknowledged"]);
  else if (f.status !== "all") q = q.eq("status", f.status);
  if (f.severity) q = q.eq("severity", f.severity);
  if (f.mine) q = q.eq("assigned_to", ctx.user.id);
  if (f.origin === "manual") q = q.eq("rule_key", "manual");
  if (f.origin === "rules") q = q.neq("rule_key", "manual");
  const [{ data, error }, members, establishments, rulesRes] = await Promise.all([
    q.order(f.status === "active" ? "last_seen_at" : "updated_at", { ascending: false }).limit(300),
    getMembers(ctx),
    getEstablishments(ctx),
    ctx.supabase.from("alert_rules").select("key, name, category, enabled").eq("org_id", ctx.org.id),
  ]);
  if (error) throw error;
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) => ALERT_SEVERITY[a.severity].rank - ALERT_SEVERITY[b.severity].rank);
  const rules = new Map((rulesRes.data ?? []).map((r) => [r.key as string, r as { key: string; name: string; category: string; enabled: boolean }]));
  const counts = (["critical", "high", "moderate", "info"] as AlertSeverity[]).map((s) => [s, rows.filter((r) => r.severity === s).length] as const);
  const handler = can(ctx.role, "alerts:handle");
  const clinicalOn = [...rules.values()].filter((r) => r.category === "clinical" && r.enabled).length;

  return (
    <>
      <PageHeader
        eyebrow="Centro de alertas"
        title="Alertas"
        description="Generadas por reglas configuradas (vencimientos, casos abiertos) o cargadas por el equipo. Las reglas clínicas solo funcionan si un profesional veterinario las revisó."
        actions={
          <>
            <RefreshAlertsButton />
            {handler ? <ManualAlertDialog members={members} establishments={establishments.filter((e) => e.active)} /> : null}
            <Button asChild variant="ghost">
              <Link href="/settings/alerts">
                <Settings2 /> Reglas
              </Link>
            </Button>
          </>
        }
      />

      {f.status === "active" ? (
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {counts.map(([s, n]) => (
            <Link
              key={s}
              href={f.severity === s ? "/alerts" : `/alerts?severity=${s}`}
              className={cn("rounded-xl border border-l-4 border-border bg-card px-4 py-3 transition-colors hover:bg-secondary/40", BORDER[s], f.severity === s && "ring-1 ring-primary/50")}
            >
              <p className="text-xs text-muted-foreground">{ALERT_SEVERITY[s].label}</p>
              <p className="text-2xl font-semibold tabular-nums">{n}</p>
            </Link>
          ))}
        </div>
      ) : null}

      <FilterForm action="/alerts" className="mb-4 flex flex-wrap items-center gap-2">
        <NativeSelect name="status" defaultValue={f.status === "active" ? "" : f.status} aria-label="Estado" className="h-9 w-auto">
          <option value="">Activas</option>
          <option value="resolved">Resueltas</option>
          <option value="dismissed">Descartadas</option>
          <option value="all">Todas</option>
        </NativeSelect>
        <NativeSelect name="severity" defaultValue={f.severity} aria-label="Nivel" className="h-9 w-auto">
          <option value="">Todos los niveles</option>
          {(Object.keys(ALERT_SEVERITY) as AlertSeverity[]).map((s) => (
            <option key={s} value={s}>
              {ALERT_SEVERITY[s].label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="origin" defaultValue={f.origin} aria-label="Origen" className="h-9 w-auto">
          <option value="">Todo origen</option>
          <option value="rules">Reglas</option>
          <option value="manual">Manuales</option>
        </NativeSelect>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <input type="checkbox" name="mine" value="1" defaultChecked={Boolean(f.mine)} className="size-4 accent-[var(--primary)]" /> Asignadas a mí
        </label>
      </FilterForm>

      {rows.length === 0 ? (
        <EmptyState icon={BellOff} title="Sin alertas para estos filtros" description={f.status === "active" ? "No hay alertas pendientes." : undefined} />
      ) : (
        <div className="grid gap-2">
          {rows.map((a) => {
            const rule = rules.get(a.rule_key);
            return (
              <Card key={a.id} className={cn("border-l-4 p-4", BORDER[a.severity], (a.status === "resolved" || a.status === "dismissed") && "opacity-70")}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={ALERT_SEVERITY[a.severity].variant}>{ALERT_SEVERITY[a.severity].label}</Badge>
                      {a.status !== "open" ? <Badge variant="outline">{ALERT_STATUS[a.status]}</Badge> : null}
                      {a.auto_resolved ? <Badge variant="secondary">Resuelta automáticamente</Badge> : null}
                      <span className="text-xs text-muted-foreground">
                        {a.rule_key === "manual" ? "Manual" : (rule?.name ?? a.rule_key)}
                        {rule?.category === "clinical" ? " · criterio clínico revisado" : ""}
                      </span>
                    </div>
                    <p className="mt-1.5 font-medium">{a.title}</p>
                    {a.detail ? <p className="text-sm text-muted-foreground">{a.detail}</p> : null}
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {a.animals ? (
                        <Link href={`/animals/${a.animals.id}`} className="hover:text-primary">
                          {a.animals.name ?? a.animals.code}
                        </Link>
                      ) : null}
                      {a.establishments ? (
                        <Link href={`/establishments/${a.establishments.id}`} className="hover:text-primary">
                          {a.establishments.name}
                        </Link>
                      ) : null}
                      {a.incident_id ? (
                        <Link href={`/incidents/${a.incident_id}`} className="hover:text-primary">
                          Ver caso
                        </Link>
                      ) : null}
                      {a.task_id && a.due_date ? (
                        <Link href={`/calendar?view=day&date=${a.due_date}&task=${a.task_id}`} className="hover:text-primary">
                          Ver en calendario
                        </Link>
                      ) : null}
                      <span>Responsable: {a.assigned_to ? memberName(members, a.assigned_to) : "sin asignar"}</span>
                      {a.due_date && !a.task_id ? <span>Límite: {formatDate(a.due_date)}</span> : null}
                      <span>Detectada {formatDateTime(a.first_seen_at, ctx.org.timezone)}</span>
                    </div>
                    {a.notes ? <p className="mt-1 text-sm">Notas: {a.notes}</p> : null}
                  </div>
                  {handler ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <AlertQuickActions id={a.id} status={a.status} />
                      <AlertManageDialog id={a.id} members={members} initial={{ status: a.status, assigned_to: a.assigned_to, due_date: a.due_date, notes: a.notes }} />
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <p className="mt-6 text-xs text-muted-foreground">
        {clinicalOn
          ? `${clinicalOn} criterio(s) clínico(s) activo(s), revisados por un profesional veterinario.`
          : "No hay criterios clínicos activos: VETGUARD no genera alertas clínicas automáticas sin la revisión de un profesional veterinario."}
      </p>
    </>
  );
}
