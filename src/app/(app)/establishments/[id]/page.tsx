import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClipboardCheck, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BarList } from "@/components/charts/bar-list";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateIn, formatNumber } from "@/lib/format";
import { ESTABLISHMENT_KIND, GENERAL_STATE, HEALTH_STATUS, INCIDENT_STATUS, SEVERITY } from "@/lib/labels";
import { uuid } from "@/lib/validation/schemas";
import { EstablishmentDialog } from "@/modules/establishments/establishment-form";
import { getEstablishmentStats, getMembers, memberName } from "@/server/lookups";
import type { Establishment, HealthStatus, Incident, Inspection } from "@/types/domain";

export const metadata: Metadata = { title: "Establecimiento" };

export default async function EstablishmentPage({ params }: PageProps<"/establishments/[id]">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const { data } = await ctx.supabase.from("establishments").select("*").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (!data) notFound();
  const e = data as Establishment;
  const [animalsRes, inspRes, incRes, stats, members] = await Promise.all([
    ctx.supabase.from("animals").select("health_status, species(name)").eq("org_id", ctx.org.id).eq("establishment_id", id).is("archived_at", null).limit(5000),
    ctx.supabase.from("inspections").select("id, kind, performed_at, inspector_id, general_state, group_label, animal_id, follow_up_required, animals(code, name)").eq("org_id", ctx.org.id).eq("establishment_id", id).is("voided_at", null).order("performed_at", { ascending: false }).limit(10),
    ctx.supabase.from("incidents").select("id, code, title, severity, status, occurred_at, suspected_outbreak").eq("org_id", ctx.org.id).eq("establishment_id", id).order("occurred_at", { ascending: false }).limit(10),
    getEstablishmentStats(ctx),
    getMembers(ctx),
  ]);
  const animals = (animalsRes.data ?? []) as unknown as { health_status: HealthStatus; species: { name: string } | null }[];
  const bySpecies = new Map<string, number>();
  const byStatus = new Map<HealthStatus, number>();
  for (const a of animals) {
    const k = a.species?.name ?? "Sin especie";
    bySpecies.set(k, (bySpecies.get(k) ?? 0) + 1);
    byStatus.set(a.health_status, (byStatus.get(a.health_status) ?? 0) + 1);
  }
  const s = stats.get(id);
  const showPrecise = can(ctx.role, "map:precise");
  const inspections = (inspRes.data ?? []) as unknown as (Pick<Inspection, "id" | "kind" | "performed_at" | "inspector_id" | "general_state" | "group_label" | "animal_id" | "follow_up_required"> & { animals: { code: string; name: string | null } | null })[];
  const incidents = (incRes.data ?? []) as Pick<Incident, "id" | "code" | "title" | "severity" | "status" | "occurred_at" | "suspected_outbreak">[];
  const n = (v: number) => formatNumber(v, 0);

  return (
    <>
      <PageHeader
        eyebrow={ESTABLISHMENT_KIND[e.kind] ?? e.kind}
        title={e.name}
        description={[e.address, e.locality, e.zone].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {can(ctx.role, "records:create") ? (
              <Button asChild>
                <Link href={`/inspections/new?establishment=${e.id}`}>
                  <ClipboardCheck /> Inspección
                </Link>
              </Button>
            ) : null}
            {can(ctx.role, "animals:write") ? (
              <Button asChild variant="outline">
                <Link href={`/animals/new?establishment=${e.id}`}>
                  <Plus /> Animal
                </Link>
              </Button>
            ) : null}
            {can(ctx.role, "establishments:manage") ? (
              <EstablishmentDialog
                establishment={e}
                trigger={
                  <Button variant="ghost">
                    <Pencil /> Editar
                  </Button>
                }
              />
            ) : null}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Datos</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm">
              {[
                ["Estado", e.active ? "Activo" : "Inactivo"],
                ["Registro", e.registry_number ?? "—"],
                ["Responsable", e.responsible_name ?? "—"],
                ["Teléfono", e.phone ?? "—"],
                ["Coordenadas", e.latitude != null ? (showPrecise ? `${e.latitude}, ${e.longitude}` : "Disponibles (precisión reservada)") : "Sin cargar"],
                ["Inspecciones (30 días)", n(s?.inspections_30d ?? 0)],
                ["Última inspección", s?.last_inspection ? formatDateIn(s.last_inspection, ctx.org.timezone) : "Nunca"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 border-b border-border/50 pb-1.5">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="text-right">{v}</dd>
                </div>
              ))}
            </dl>
            {e.notes ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{e.notes}</p> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Animales por especie</CardTitle>
              <CardDescription>{n(animals.length)} activos</CardDescription>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link href={`/animals?establishment=${e.id}`}>Ver listado</Link>
            </Button>
          </CardHeader>
          <CardContent>
            <BarList items={[...bySpecies].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, label: k, value: v }))} format={n} emptyText="Sin animales asignados." />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Estado sanitario</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList items={[...byStatus].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, label: HEALTH_STATUS[k].label, value: v }))} format={n} emptyText="Sin animales asignados." />
          </CardContent>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Últimas inspecciones</CardTitle>
          </CardHeader>
          <CardContent>
            {inspections.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin inspecciones registradas.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {inspections.map((i) => (
                  <li key={i.id}>
                    <Link href={`/inspections/${i.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 hover:text-primary">
                      <span className="w-28 shrink-0 text-xs text-muted-foreground">{formatDateIn(i.performed_at, ctx.org.timezone)}</span>
                      <span className="min-w-0 flex-1 truncate">{i.animals ? (i.animals.name ?? i.animals.code) : (i.group_label ?? "Bioseguridad")}</span>
                      {i.general_state ? <Badge variant={GENERAL_STATE[i.general_state].variant}>{GENERAL_STATE[i.general_state].label}</Badge> : null}
                      {i.follow_up_required ? <Badge variant="warning">Seguimiento</Badge> : null}
                      <span className="text-xs text-muted-foreground">{memberName(members, i.inspector_id)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Casos</CardTitle>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin casos registrados.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {incidents.map((i) => (
                  <li key={i.id}>
                    <Link href={`/incidents/${i.id}`} className="flex items-center gap-2 hover:text-primary">
                      <span className="font-mono text-xs text-muted-foreground">{i.code}</span>
                      <span className="min-w-0 flex-1 truncate">{i.title}</span>
                      <Badge variant={i.suspected_outbreak ? "destructive" : SEVERITY[i.severity].variant}>{i.suspected_outbreak ? "Brote?" : SEVERITY[i.severity].label}</Badge>
                      <Badge variant={INCIDENT_STATUS[i.status].variant}>{INCIDENT_STATUS[i.status].label}</Badge>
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
