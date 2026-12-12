import Link from "next/link";
import type { Metadata } from "next";
import { Plus, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateIn } from "@/lib/format";
import { INCIDENT_STATUS, SEVERITY } from "@/lib/labels";
import { orIlike, searchTerm } from "@/lib/search";
import { getEstablishments, getMembers, memberName } from "@/server/lookups";
import type { Incident, IncidentStatus, Severity } from "@/types/domain";

export const metadata: Metadata = { title: "Casos" };
const PAGE_SIZE = 40;
const UUID_RE = /^[0-9a-f-]{36}$/i;

type Row = Pick<Incident, "id" | "code" | "title" | "severity" | "status" | "suspected_outbreak" | "zoonotic_suspicion" | "occurred_at" | "affected_count" | "assigned_to" | "vet_notified" | "source"> & {
  animals: { code: string; name: string | null } | null;
  establishments: { name: string } | null;
};

export default async function IncidentsPage({ searchParams }: PageProps<"/incidents">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const f = {
    status: ["active", "all", ...Object.keys(INCIDENT_STATUS)].includes(str("status")) ? str("status") : "active",
    severity: Object.keys(SEVERITY).includes(str("severity")) ? str("severity") : "",
    establishment: UUID_RE.test(str("establishment")) ? str("establishment") : "",
    outbreak: str("outbreak") === "1" ? "1" : "",
    q: searchTerm(str("q")),
  };
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  let q = ctx.supabase
    .from("incidents")
    .select("id, code, title, severity, status, suspected_outbreak, zoonotic_suspicion, occurred_at, affected_count, assigned_to, vet_notified, source, animals(code, name), establishments(name)", { count: "exact" })
    .eq("org_id", ctx.org.id);
  if (f.status === "active") q = q.in("status", ["open", "monitoring"]);
  else if (f.status !== "all") q = q.eq("status", f.status as IncidentStatus);
  if (f.severity) q = q.eq("severity", f.severity as Severity);
  if (f.establishment) q = q.eq("establishment_id", f.establishment);
  if (f.outbreak) q = q.eq("suspected_outbreak", true);
  if (f.q) q = q.or(orIlike(["title", "code", "description"], f.q));
  const [{ data, count, error }, establishments, members] = await Promise.all([
    q.order("occurred_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    getEstablishments(ctx),
    getMembers(ctx),
  ]);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];
  const params = Object.fromEntries(Object.entries(f).filter(([k, v]) => v && !(k === "status" && v === "active"))) as Record<string, string>;
  return (
    <>
      <PageHeader
        eyebrow="Seguimiento"
        title="Casos e incidentes"
        description="Casos clínicos, sospechas de brote y eventos sanitarios con su bitácora de seguimiento."
        actions={
          can(ctx.role, "records:create") ? (
            <Button asChild>
              <Link href="/incidents/new">
                <Plus /> Registrar caso
              </Link>
            </Button>
          ) : null
        }
      />
      <FilterForm action="/incidents" className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]">
        <Input name="q" defaultValue={f.q} placeholder="Buscar por título, código o descripción" aria-label="Buscar casos" />
        <NativeSelect name="status" defaultValue={f.status} aria-label="Estado">
          <option value="active">Activos (abiertos y en seguimiento)</option>
          <option value="all">Todos</option>
          {Object.entries(INCIDENT_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="severity" defaultValue={f.severity} aria-label="Severidad">
          <option value="">Toda severidad</option>
          {Object.entries(SEVERITY).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="establishment" defaultValue={f.establishment} aria-label="Establecimiento">
          <option value="">Todos los establecimientos</option>
          {establishments.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </NativeSelect>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <input type="checkbox" name="outbreak" value="1" defaultChecked={Boolean(f.outbreak)} className="size-4 accent-[var(--destructive)]" /> Brotes
          </label>
          <Button type="submit" size="sm" variant="secondary">
            Aplicar
          </Button>
        </div>
      </FilterForm>
      {rows.length === 0 ? (
        <EmptyState icon={ShieldAlert} title="Sin casos para mostrar" description={f.status === "active" ? "No hay casos activos." : "Ningún caso coincide con los filtros."} />
      ) : (
        <Card className="gap-0 py-0">
          <ul className="stagger divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/incidents/${r.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-accent/30 sm:px-5">
                  <span className="w-20 shrink-0 font-mono text-xs text-muted-foreground">{r.code}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.animals ? (r.animals.name ?? r.animals.code) : `${r.affected_count} animal(es)`} · {r.establishments?.name ?? "Sin establecimiento"} · {formatDateIn(r.occurred_at, ctx.org.timezone)}
                      {r.assigned_to ? ` · ${memberName(members, r.assigned_to)}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {r.suspected_outbreak ? <Badge variant="destructive">Sospecha de brote</Badge> : null}
                    {r.zoonotic_suspicion ? <Badge variant="warning">Zoonosis</Badge> : null}
                    {r.vet_notified ? <Badge variant="info">Veterinario notificado</Badge> : null}
                    <Badge variant={SEVERITY[r.severity].variant}>{SEVERITY[r.severity].label}</Badge>
                    <Badge variant={INCIDENT_STATUS[r.status].variant}>{INCIDENT_STATUS[r.status].label}</Badge>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/incidents" params={params} />
          </div>
        </Card>
      )}
    </>
  );
}
