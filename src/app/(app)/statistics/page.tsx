import Link from "next/link";
import type { Metadata } from "next";
import { Siren } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarList } from "@/components/charts/bar-list";
import { MonthlyChart } from "@/components/charts/lazy";
import type { MonthlyDatum } from "@/components/charts/monthly-chart";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Button } from "@/components/ui/button";
import { requireOrg } from "@/lib/auth/session";
import { addDays, isIsoDate, todayIn } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { INCIDENT_STATUS, SEVERITY } from "@/lib/labels";
import { getMembers, memberName } from "@/server/lookups";
import type { IncidentStatus, Severity } from "@/types/domain";

export const metadata: Metadata = { title: "Estadísticas y tendencias" };

interface Stats {
  species: { species_id: string; name: string; animals: number; follow_up: number; incidents: number; inspections: number; vaccinated_365: number; dewormed_180: number }[];
  monthly: MonthlyDatum[];
  severity: Partial<Record<Severity, number>>;
  top_signs: { sign: string; count: number }[];
  recurrent_animals: { id: string; code: string; name: string | null; incidents: number; last: string }[];
  by_establishment: { id: string; name: string; zone: string | null; incidents: number; outbreaks: number }[];
  outbreaks: { id: string; code: string; title: string; occurred_at: string; status: IncidentStatus; affected: number; establishment: string | null; zoonotic: boolean; vet_notified: boolean }[];
  by_inspector: { user_id: string; count: number }[];
  resolution_days: number | null;
  totals: { incidents: number; inspections: number; animals: number; health_events: number };
}

const RANGES = { "90": "Últimos 90 días", "180": "Últimos 6 meses", "365": "Últimos 12 meses", "730": "Últimos 24 meses" } as const;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

export default async function StatisticsPage({ searchParams }: PageProps<"/statistics">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const today = todayIn(ctx.org.timezone);
  const custom = isIsoDate(str("from")) && isIsoDate(str("to")) && str("from") <= str("to");
  const range = str("range") in RANGES ? (str("range") as keyof typeof RANGES) : "365";
  const from = custom ? str("from") : addDays(today, -Number(range));
  const to = custom ? str("to") : today;

  const [{ data, error }, members] = await Promise.all([ctx.supabase.rpc("statistics_summary", { p_org: ctx.org.id, p_from: from, p_to: to }), getMembers(ctx)]);
  if (error) throw error;
  const s = data as Stats;
  const sevItems = (["critical", "high", "moderate", "low"] as Severity[]).map((k) => ({ key: k, label: SEVERITY[k].label, value: s.severity[k] ?? 0 }));

  return (
    <>
      <PageHeader eyebrow="Inteligencia" title="Estadísticas y tendencias" description={`Período: ${formatDate(from)} al ${formatDate(to)}. Los casos descartados no se cuentan.`} />

      <FilterForm action="/statistics" className="mb-5 flex flex-wrap items-end gap-2">
        <div className="inline-flex flex-wrap rounded-lg border border-border bg-card p-0.5">
          {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((r) => (
            <Link key={r} href={`/statistics?range=${r}`} className={`rounded-md px-3 py-1.5 text-sm ${!custom && range === r ? "bg-secondary text-foreground" : "text-muted-foreground"}`}>
              {RANGES[r]}
            </Link>
          ))}
        </div>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Desde
          <Input type="date" name="from" defaultValue={custom ? from : ""} className="h-9 w-auto" />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Hasta
          <Input type="date" name="to" defaultValue={custom ? to : ""} max={today} className="h-9 w-auto" />
        </label>
        <Button type="submit" variant="outline" size="sm" className="h-9">
          Aplicar
        </Button>
      </FilterForm>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Casos en el período" value={String(s.totals.incidents)} href="/incidents?status=all" />
        <StatCard label="Inspecciones" value={String(s.totals.inspections)} href="/inspections" />
        <StatCard label="Actuaciones sanitarias" value={String(s.totals.health_events)} />
        <StatCard label="Días promedio de resolución" value={s.resolution_days != null ? String(s.resolution_days) : "—"} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Tendencia mensual</CardTitle>
          </CardHeader>
          <CardContent>
            <MonthlyChart data={s.monthly} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Signos más frecuentes</CardTitle>
              <CardDescription>En casos e inspecciones del período.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <BarList items={s.top_signs.map((t) => ({ key: t.sign, label: t.sign, value: t.count }))} format={(v) => String(v)} />
          </CardContent>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader>
            <div>
              <CardTitle>Por especie</CardTitle>
              <CardDescription>Cobertura: animales activos con vacunación registrada en los últimos 12 meses y desparasitación en los últimos 6.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Especie</TableHead>
                  <TableHead className="text-right">Animales</TableHead>
                  <TableHead className="text-right">En seguimiento</TableHead>
                  <TableHead className="text-right">Casos</TableHead>
                  <TableHead className="text-right">Inspecciones</TableHead>
                  <TableHead className="text-right">Vacunación 12 m</TableHead>
                  <TableHead className="text-right">Desparasitación 6 m</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.species.map((r) => (
                  <TableRow key={r.species_id}>
                    <TableCell className="font-medium">
                      <Link href={`/animals?species=${r.species_id}`} className="hover:text-primary">
                        {r.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-right tabular">{r.animals}</TableCell>
                    <TableCell className="text-right tabular">{r.follow_up}</TableCell>
                    <TableCell className="text-right tabular">{r.incidents}</TableCell>
                    <TableCell className="text-right tabular">{r.inspections}</TableCell>
                    <TableCell className="text-right tabular">{pct(r.vaccinated_365, r.animals)}</TableCell>
                    <TableCell className="text-right tabular">{pct(r.dewormed_180, r.animals)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Casos por severidad</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList items={sevItems} format={(v) => String(v)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Animales recurrentes</CardTitle>
              <CardDescription>Dos o más casos en el período.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {s.recurrent_animals.length ? (
              <ul className="divide-y divide-border text-sm">
                {s.recurrent_animals.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/animals/${a.id}?tab=incidents`} className="hover:text-primary">
                      {a.name ?? a.code} <span className="text-xs text-muted-foreground">{a.code}</span>
                    </Link>
                    <span className="text-xs text-muted-foreground">
                      <span className="font-medium text-foreground tabular">{a.incidents}</span> casos · último {formatDate(a.last.slice(0, 10))}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Ningún animal con casos repetidos.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Inspecciones por integrante</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList items={s.by_inspector.map((r) => ({ key: r.user_id, label: memberName(members, r.user_id), value: r.count }))} format={(v) => String(v)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Casos por establecimiento</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              items={s.by_establishment.slice(0, 10).map((r) => ({ key: r.id, label: r.name, value: r.incidents, hint: [r.zone, r.outbreaks ? `${r.outbreaks} con sospecha de brote` : ""].filter(Boolean).join(" · ") || undefined }))}
              format={(v) => String(v)}
            />
          </CardContent>
        </Card>
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <Siren className="size-4 text-destructive" /> Registro de brotes sospechados
              </CardTitle>
              <CardDescription>Casos marcados como sospecha de brote. La notificación a la autoridad sanitaria la evalúa el profesional veterinario.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {s.outbreaks.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Caso</TableHead>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Establecimiento</TableHead>
                    <TableHead className="text-right">Afectados</TableHead>
                    <TableHead>Estado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.outbreaks.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell>
                        <Link href={`/incidents/${o.id}`} className="hover:text-primary">
                          <span className="font-mono text-xs text-muted-foreground">{o.code}</span> {o.title}
                        </Link>
                        <div className="mt-0.5 flex gap-1">
                          {o.zoonotic ? <Badge variant="warning">Zoonosis</Badge> : null}
                          <Badge variant={o.vet_notified ? "success" : "outline"}>{o.vet_notified ? "Veterinario notificado" : "Sin notificar"}</Badge>
                        </div>
                      </TableCell>
                      <TableCell>{formatDate(o.occurred_at.slice(0, 10))}</TableCell>
                      <TableCell>{o.establishment ?? "—"}</TableCell>
                      <TableCell className="text-right tabular">{o.affected}</TableCell>
                      <TableCell>
                        <Badge variant={INCIDENT_STATUS[o.status].variant}>{INCIDENT_STATUS[o.status].label}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-muted-foreground">Sin sospechas de brote registradas en el período.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
