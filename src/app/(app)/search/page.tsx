import Link from "next/link";
import type { Metadata } from "next";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AnimalAvatar } from "@/components/animals/animal-avatar";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { HEALTH_STATUS, INCIDENT_STATUS, SEVERITY } from "@/lib/labels";
import { orIlike, searchTerm } from "@/lib/search";
import type { HealthStatus, IncidentStatus, Severity } from "@/types/domain";

export const metadata: Metadata = { title: "Buscar" };

/**
 * Búsqueda unificada: animales (nombre, identificador, caravana, microchip, raza,
 * pelaje, señas), casos (código, título, signos), establecimientos e inspecciones
 * (observaciones). Reconoce códigos de caso y números de microchip.
 */
export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const q = searchTerm(sp.q);
  const chip = /^\d{9,15}$/.test(q.replace(/\s/g, "")) ? q.replace(/\s/g, "") : null;
  const caseCode = /^[A-Za-z]{1,4}-?\d{1,6}$/.test(q) ? q.toUpperCase() : null;

  const results = q.length >= 2
    ? await Promise.all([
        ctx.supabase
          .from("animals")
          .select("id, code, name, tag_number, microchip, breed, health_status, photo_path, archived_at, species(name), establishments(name)")
          .eq("org_id", ctx.org.id)
          .or(chip ? `microchip.ilike.${chip},tag_number.ilike.*${chip}*` : orIlike(["name", "code", "tag_number", "microchip", "breed", "color", "markings", "owner_name"], q))
          .order("archived_at", { ascending: true, nullsFirst: true })
          .limit(30),
        ctx.supabase
          .from("incidents")
          .select("id, code, title, severity, status, occurred_at")
          .eq("org_id", ctx.org.id)
          .or(caseCode ? `code.ilike.*${caseCode}*` : `${orIlike(["code", "title", "description"], q)},signs.cs.{"${q.toLowerCase()}"}`)
          .order("occurred_at", { ascending: false })
          .limit(20),
        ctx.supabase.from("establishments").select("id, name, locality, zone, registry_number").eq("org_id", ctx.org.id).or(orIlike(["name", "locality", "zone", "registry_number", "responsible_name"], q)).limit(10),
        ctx.supabase
          .from("inspections")
          .select("id, performed_at, kind, observations, animals(code, name)")
          .eq("org_id", ctx.org.id)
          .is("voided_at", null)
          .or(`${orIlike(["observations", "lesions", "group_label"], q)},clinical_signs.cs.{"${q.toLowerCase()}"}`)
          .order("performed_at", { ascending: false })
          .limit(15),
      ])
    : null;
  const [animals, incidents, establishments, inspections] = results ?? [];
  const total = results ? results.reduce((s, r) => s + (r.data?.length ?? 0), 0) : 0;

  return (
    <>
      <PageHeader eyebrow="Búsqueda" title="Buscar" description="Animales, caravanas, microchips, casos, establecimientos y observaciones de inspecciones." />
      <form method="get" role="search" className="relative mb-6 max-w-2xl">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input name="q" defaultValue={q} autoFocus placeholder="Ej.: Luna, 032 0001234, C-0012, tos, La Esperanza…" className="h-11 pl-9" aria-label="Buscar" />
      </form>

      {!results ? (
        <EmptyState icon={Search} title="Escribí al menos 2 caracteres" description="Podés buscar por nombre, caravana, microchip, código de caso, signo observado o establecimiento." />
      ) : total === 0 ? (
        <EmptyState icon={Search} title={`Sin resultados para "${q}"`} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {animals?.data?.length ? (
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Animales ({animals.data.length})</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {animals.data.map((a) => {
                  const sp2 = a.species as unknown as { name: string } | null;
                  const est = a.establishments as unknown as { name: string } | null;
                  return (
                    <Link key={a.id} href={`/animals/${a.id}`} className="flex items-center gap-3 rounded-lg border border-border p-2.5 transition-colors hover:bg-secondary/40">
                      <AnimalAvatar name={a.name ?? a.code} />
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {a.name ?? a.code} {a.archived_at ? <Badge variant="outline">Baja</Badge> : null}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {[a.code, sp2?.name, a.tag_number ? `Caravana ${a.tag_number}` : null, a.microchip ? `Chip ${a.microchip}` : null, est?.name].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <Badge variant={HEALTH_STATUS[a.health_status as HealthStatus].variant} className="ml-auto shrink-0">
                        {HEALTH_STATUS[a.health_status as HealthStatus].label}
                      </Badge>
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}
          {incidents?.data?.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Casos ({incidents.data.length})</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1">
                {incidents.data.map((c) => (
                  <Link key={c.id} href={`/incidents/${c.id}`} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-secondary/40">
                    <span className="min-w-0 truncate">
                      <span className="font-mono text-xs text-muted-foreground">{c.code}</span> {c.title}
                    </span>
                    <span className="flex shrink-0 gap-1">
                      <Badge variant={SEVERITY[c.severity as Severity].variant}>{SEVERITY[c.severity as Severity].label}</Badge>
                      <Badge variant="outline">{INCIDENT_STATUS[c.status as IncidentStatus].label}</Badge>
                    </span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
          {establishments?.data?.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Establecimientos ({establishments.data.length})</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1">
                {establishments.data.map((e) => (
                  <Link key={e.id} href={`/establishments/${e.id}`} className="rounded-md px-2 py-1.5 text-sm hover:bg-secondary/40">
                    {e.name} <span className="text-xs text-muted-foreground">{[e.zone, e.locality, e.registry_number].filter(Boolean).join(" · ")}</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
          {inspections?.data?.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Inspecciones ({inspections.data.length})</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1">
                {inspections.data.map((i) => {
                  const a = i.animals as unknown as { code: string; name: string | null } | null;
                  return (
                    <Link key={i.id} href={`/inspections/${i.id}`} className="rounded-md px-2 py-1.5 text-sm hover:bg-secondary/40">
                      <span className="text-xs text-muted-foreground">{formatDate(i.performed_at.slice(0, 10))}</span> {a ? (a.name ?? a.code) : "Grupo / establecimiento"}
                      {i.observations ? <span className="block truncate text-xs text-muted-foreground">{i.observations}</span> : null}
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </>
  );
}
