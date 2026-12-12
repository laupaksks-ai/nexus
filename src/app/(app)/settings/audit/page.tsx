import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/shared/pagination";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Auditoría" };

const PAGE_SIZE = 50;

const ACTION_LABELS: Record<string, string> = {
  insert: "Creó",
  update: "Modificó",
  delete: "Eliminó",
};

const ENTITY_LABELS: Record<string, string> = {
  animals: "animal",
  establishments: "establecimiento",
  species: "especie",
  health_events: "evento sanitario",
  inspections: "inspección",
  incidents: "caso",
  incident_updates: "seguimiento de caso",
  animal_notes: "observación",
  attachments: "adjunto",
  tasks: "tarea",
  protocols: "protocolo",
  alert_rules: "regla de alerta",
  alerts: "alerta",
  memberships: "membresía",
  invitations: "invitación",
  organizations: "organización",
  ai_analyses: "análisis de VETGUARD Intelligence",
  report: "informe",
  backup: "respaldo",
  qr: "código QR",
};

const EVENT_LABELS: Record<string, string> = {
  "report.generated": "Generó un informe PDF",
  "backup.exported": "Exportó un respaldo de datos",
  "data.exported": "Exportó datos (CSV)",
  "qr.rotated": "Regeneró el código QR de un animal",
  "ai.analysis": "Consultó a VETGUARD Intelligence",
  "sync.batch": "Sincronizó registros cargados sin conexión",
  "offline.snapshot": "Descargó la copia de trabajo sin conexión",
};

const FILTERS: { key: string; label: string }[] = [
  { key: "", label: "Todo" },
  { key: "animals", label: "Animales" },
  { key: "health_events", label: "Sanidad" },
  { key: "inspections", label: "Inspecciones" },
  { key: "incidents", label: "Casos" },
  { key: "alerts", label: "Alertas" },
  { key: "protocols", label: "Protocolos" },
  { key: "alert_rules", label: "Reglas" },
  { key: "memberships", label: "Equipo" },
];

function describe(action: string, entity: string) {
  if (EVENT_LABELS[action]) return EVENT_LABELS[action];
  const what = ENTITY_LABELS[entity] ?? entity;
  if (ACTION_LABELS[action]) return `${ACTION_LABELS[action]} ${what}`;
  return `${action.replaceAll("_", " ")} · ${what}`;
}

function formatValue(v: unknown) {
  if (v === null || v === undefined || v === "") return "∅";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const ctx = await requireOrg("audit:read");
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const entity = typeof sp.entity === "string" && FILTERS.some((f) => f.key === sp.entity) ? sp.entity : "";

  let query = ctx.supabase
    .from("audit_logs")
    .select("id, actor_id, action, entity_type, entity_id, summary, changes, metadata, created_at", { count: "exact" })
    .eq("org_id", ctx.org.id);
  if (entity) query = query.eq("entity_type", entity);
  const { data, count, error } = await query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw error;
  const actorIds = [...new Set((data ?? []).map((l) => l.actor_id).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors ?? []).map((a) => [a.id, a.full_name || a.email || "Usuario"]));

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Registro de auditoría</CardTitle>
          <CardDescription>
            Cada alta, modificación, anulación y eliminación queda registrada por la base de datos con su autor y los valores anteriores. Es de solo lectura: nadie
            puede editarlo ni borrarlo desde la aplicación.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <nav aria-label="Filtrar por tipo" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f.key || "all"}
              href={f.key ? `/settings/audit?entity=${f.key}` : "/settings/audit"}
              aria-current={entity === f.key ? "page" : undefined}
              className={cn(
                "rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground",
                entity === f.key && "border-primary/40 bg-primary/10 text-primary",
              )}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        {(data ?? []).length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Todavía no hay eventos registrados.</p>
        ) : (
          <>
            <ol className="divide-y divide-border">
              {(data ?? []).map((l) => {
                const changes = (l.changes ?? {}) as Record<string, [unknown, unknown]>;
                const changeKeys = Object.keys(changes).filter((k) => !["updated_at"].includes(k));
                return (
                  <li key={l.id} className="grid gap-1 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium">{describe(l.action, l.entity_type)}</span>
                      {l.action === "delete" ? <Badge variant="destructive">eliminación</Badge> : null}
                      <span className="text-muted-foreground">{l.actor_id ? (actorName.get(l.actor_id) ?? "Ex miembro") : "Sistema"}</span>
                      <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">{formatDateTime(l.created_at)}</span>
                    </div>
                    {l.summary ? <p className="text-muted-foreground">{l.summary}</p> : null}
                    {changeKeys.length ? (
                      <ul className="mt-1 grid gap-0.5 font-mono text-xs text-muted-foreground">
                        {changeKeys.slice(0, 8).map((k) => (
                          <li key={k} className="truncate">
                            <span className="text-foreground/80">{k}</span>: {formatValue(changes[k]?.[0])} → <span className="text-primary">{formatValue(changes[k]?.[1])}</span>
                          </li>
                        ))}
                        {changeKeys.length > 8 ? <li>… y {changeKeys.length - 8} campos más</li> : null}
                      </ul>
                    ) : null}
                    {!l.summary && !changeKeys.length && Object.keys(l.metadata ?? {}).length ? (
                      <p className="truncate font-mono text-xs text-muted-foreground">{JSON.stringify(l.metadata)}</p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/settings/audit" params={entity ? { entity } : {}} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
