import Link from "next/link";
import type { Metadata } from "next";
import { MapPinOff } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HealthMap } from "@/components/map/health-map";
import { MAP_STATUS, type MapPoint, type MapStatus } from "@/components/map/map-types";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { getEstablishmentStats, getEstablishments } from "@/server/lookups";

export const metadata: Metadata = { title: "Mapa sanitario" };

function statusOf(s: { outbreaks: number; active: number; followUp: number }): MapStatus {
  if (s.outbreaks) return "outbreak";
  if (s.active) return "active";
  if (s.followUp) return "follow_up";
  return "ok";
}

interface ZoneAgg {
  zone: string;
  establishments: number;
  animals: number;
  followUp: number;
  active: number;
  outbreaks: number;
  lat: number[];
  lng: number[];
}

export default async function MapPage() {
  const ctx = await requireOrg();
  const precise = can(ctx.role, "map:precise");
  const [establishments, stats] = await Promise.all([getEstablishments(ctx), getEstablishmentStats(ctx)]);
  const zones = new Map<string, ZoneAgg>();
  for (const e of establishments.filter((x) => x.active)) {
    const st = stats.get(e.id);
    const key = e.zone?.trim() || e.locality?.trim() || "Sin zona asignada";
    const z = zones.get(key) ?? { zone: key, establishments: 0, animals: 0, followUp: 0, active: 0, outbreaks: 0, lat: [], lng: [] };
    z.establishments++;
    z.animals += st?.animals ?? 0;
    z.followUp += st?.follow_up ?? 0;
    z.active += st?.active_incidents ?? 0;
    z.outbreaks += st?.outbreaks ?? 0;
    if (e.latitude != null && e.longitude != null) {
      z.lat.push(e.latitude);
      z.lng.push(e.longitude);
    }
    zones.set(key, z);
  }
  const zoneList = [...zones.values()].sort((a, b) => b.outbreaks - a.outbreaks || b.active - a.active || b.animals - a.animals);

  // Con permiso: ubicación de cada establecimiento. Sin permiso (rol Consulta): un
  // área aproximada por zona, con el centro redondeado (~10 km) y radio amplio.
  const points: MapPoint[] = precise
    ? establishments
        .filter((e) => e.active && e.latitude != null && e.longitude != null)
        .map((e) => {
          const st = stats.get(e.id);
          const s = { outbreaks: st?.outbreaks ?? 0, active: st?.active_incidents ?? 0, followUp: st?.follow_up ?? 0 };
          return {
            id: e.id,
            lat: e.latitude!,
            lng: e.longitude!,
            title: e.name,
            subtitle: [e.zone, e.locality].filter(Boolean).join(" · "),
            status: statusOf(s),
            animals: st?.animals ?? 0,
            followUp: s.followUp,
            activeIncidents: s.active,
            outbreaks: s.outbreaks,
            href: `/establishments/${e.id}`,
          };
        })
    : zoneList
        .filter((z) => z.lat.length)
        .map((z) => ({
          id: z.zone,
          lat: Math.round((z.lat.reduce((a, b) => a + b, 0) / z.lat.length) * 10) / 10,
          lng: Math.round((z.lng.reduce((a, b) => a + b, 0) / z.lng.length) * 10) / 10,
          title: z.zone,
          subtitle: `${z.establishments} establecimiento(s) · ubicación aproximada`,
          status: statusOf(z),
          animals: z.animals,
          followUp: z.followUp,
          activeIncidents: z.active,
          outbreaks: z.outbreaks,
          approxRadius: 12_000,
        }));
  const withoutCoords = establishments.filter((e) => e.active && (e.latitude == null || e.longitude == null)).length;

  return (
    <>
      <PageHeader
        eyebrow="Inteligencia"
        title="Mapa sanitario"
        description={
          precise
            ? "Situación sanitaria por establecimiento. Las ubicaciones son datos reservados de la organización: no se publican ni se comparten fuera de ella."
            : "Situación sanitaria agregada por zona. Tu rol ve áreas aproximadas, sin ubicaciones precisas."
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="p-2">
          <div className="h-[58dvh] min-h-[360px]">
            {points.length ? (
              <HealthMap points={points} />
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                <MapPinOff className="size-6" />
                Ningún establecimiento tiene coordenadas cargadas.
                {can(ctx.role, "establishments:manage") ? (
                  <Link href="/establishments" className="text-primary hover:underline">
                    Cargar ubicación en Establecimientos
                  </Link>
                ) : null}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pb-1 pt-3 text-xs text-muted-foreground">
            {(Object.keys(MAP_STATUS) as MapStatus[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className="size-2.5 rounded-full" style={{ background: MAP_STATUS[k].color }} aria-hidden /> {MAP_STATUS[k].label}
              </span>
            ))}
            {withoutCoords ? <span>· {withoutCoords} establecimiento(s) sin coordenadas</span> : null}
          </div>
        </Card>
        <Card className="h-fit">
          <CardHeader>
            <div>
              <CardTitle>Por zona</CardTitle>
              <CardDescription>Agrupado por zona o localidad declarada.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {zoneList.map((z) => {
                const st = statusOf(z);
                return (
                  <li key={z.zone} className="py-2.5">
                    <p className="flex items-center gap-2 font-medium">
                      <span className="size-2.5 rounded-full" style={{ background: MAP_STATUS[st].color }} aria-hidden />
                      {z.zone}
                      <span className="sr-only">({MAP_STATUS[st].label})</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {z.establishments} establ. · {z.animals} animales · {z.followUp} en seguimiento · {z.active} casos activos
                      {z.outbreaks ? ` · ${z.outbreaks} sospecha(s) de brote` : ""}
                    </p>
                  </li>
                );
              })}
              {!zoneList.length ? <li className="py-2 text-muted-foreground">Sin establecimientos.</li> : null}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
