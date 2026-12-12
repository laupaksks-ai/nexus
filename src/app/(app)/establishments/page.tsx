import Link from "next/link";
import type { Metadata } from "next";
import { Building2, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateIn } from "@/lib/format";
import { ESTABLISHMENT_KIND } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { EstablishmentDialog } from "@/modules/establishments/establishment-form";
import { getEstablishments, getEstablishmentStats } from "@/server/lookups";

export const metadata: Metadata = { title: "Establecimientos" };

export default async function EstablishmentsPage() {
  const ctx = await requireOrg();
  const [list, stats] = await Promise.all([getEstablishments(ctx), getEstablishmentStats(ctx)]);
  const manage = can(ctx.role, "establishments:manage");
  const zones = [...new Set(list.map((e) => e.zone ?? "Sin zona asignada"))].sort((a, b) => a.localeCompare(b));

  return (
    <>
      <PageHeader eyebrow="Recursos" title="Establecimientos" description="Campos, tambos, haras, refugios, clínicas y demás dependencias, agrupados por zona sanitaria." actions={manage ? <EstablishmentDialog /> : null} />
      {list.length === 0 ? (
        <EmptyState icon={Building2} title="Sin establecimientos" description="Cargá los lugares donde se alojan los animales para ubicarlos en el mapa y agrupar las estadísticas." action={manage ? <EstablishmentDialog /> : undefined} />
      ) : (
        <div className="grid gap-6">
          {zones.map((zone) => (
            <section key={zone} aria-labelledby={`zone-${zone}`}>
              <h2 id={`zone-${zone}`} className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {zone}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {list
                  .filter((e) => (e.zone ?? "Sin zona asignada") === zone)
                  .map((e) => {
                    const s = stats.get(e.id);
                    return (
                      <Link key={e.id} href={`/establishments/${e.id}`} className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <Card className={cn("h-full gap-3 px-5 py-4 transition-colors hover:border-primary/40", !e.active && "opacity-60")}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium">{e.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {ESTABLISHMENT_KIND[e.kind] ?? e.kind}
                                {e.locality ? ` · ${e.locality}` : ""}
                              </p>
                            </div>
                            {!e.active ? <Badge variant="secondary">Inactivo</Badge> : s?.outbreaks ? <Badge variant="destructive">Sospecha de brote</Badge> : null}
                          </div>
                          <dl className="grid grid-cols-3 gap-2 text-center">
                            <Stat label="Animales" value={s?.animals ?? 0} />
                            <Stat label="Seguimiento" value={s?.follow_up ?? 0} warn={(s?.follow_up ?? 0) > 0} />
                            <Stat label="Casos activos" value={s?.active_incidents ?? 0} warn={(s?.active_incidents ?? 0) > 0} />
                          </dl>
                          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <MapPin className="size-3.5" />
                            {e.latitude != null ? "Georreferenciado" : "Sin coordenadas"} · Última inspección: {s?.last_inspection ? formatDateIn(s.last_inspection, ctx.org.timezone) : "nunca"}
                          </p>
                        </Card>
                      </Link>
                    );
                  })}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function Stat({ label, value, warn }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-lg bg-muted/40 px-2 py-1.5">
      <dd className={cn("text-lg font-semibold tabular", warn && "text-warning")}>{value}</dd>
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
    </div>
  );
}
