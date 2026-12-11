import Link from "next/link";
import type { Metadata } from "next";
import { BookOpen, ClipboardCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { BIOSECURITY_CHECKLIST, checklistScore, LIBRARY } from "@/lib/biosecurity";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "Centro de bioseguridad" };

const CATEGORY: Record<string, string> = {
  higiene: "Higiene",
  desinfeccion: "Limpieza y desinfección",
  residuos: "Residuos",
  vectores: "Vectores",
  zoonosis: "Zoonosis",
  cuarentena: "Cuarentena",
  manejo: "Manejo seguro",
  transmisibles: "Enfermedades transmisibles",
};

export default async function BiosecurityPage() {
  const ctx = await requireOrg();
  const { data } = await ctx.supabase
    .from("inspections")
    .select("id, performed_at, checklist, establishment_id, establishments(name)")
    .eq("org_id", ctx.org.id)
    .eq("kind", "biosecurity")
    .is("voided_at", null)
    .order("performed_at", { ascending: false })
    .limit(200);
  const latest = new Map<string, { id: string; date: string; name: string; pct: number | null; fail: number }>();
  const failures = new Map<string, number>();
  for (const i of data ?? []) {
    const key = i.establishment_id ?? "none";
    const checklist = (i.checklist ?? {}) as Record<string, string>;
    if (!latest.has(key)) {
      const s = checklistScore(checklist);
      latest.set(key, { id: i.id, date: i.performed_at, name: (i.establishments as unknown as { name: string } | null)?.name ?? "Sin establecimiento", pct: s.pct, fail: s.fail });
      for (const [k, v] of Object.entries(checklist)) if (v === "fail") failures.set(k, (failures.get(k) ?? 0) + 1);
    }
  }
  const labels = new Map(BIOSECURITY_CHECKLIST.flatMap((s) => s.items.map((i) => [i.key, i.label] as const)));
  const topFailures = [...failures.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const writer = can(ctx.role, "records:create");

  return (
    <>
      <PageHeader
        eyebrow="Recursos"
        title="Centro de bioseguridad"
        description="Listas de verificación para relevar establecimientos y una biblioteca de consulta con medidas preventivas generales. No reemplaza la normativa local ni las indicaciones del profesional veterinario."
        actions={
          writer ? (
            <Button asChild>
              <Link href="/inspections/new?kind=biosecurity">
                <ClipboardCheck /> Relevamiento de bioseguridad
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Último relevamiento por establecimiento</CardTitle>
              <CardDescription>Porcentaje de ítems que cumplen, sobre los aplicables.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {latest.size ? (
              <ul className="divide-y divide-border text-sm">
                {[...latest.values()].map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link href={`/inspections/${l.id}`} className="min-w-0 hover:text-primary">
                      <span className="font-medium">{l.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {formatDate(l.date.slice(0, 10))}
                        {l.fail ? ` · ${l.fail} ítem(s) a corregir` : ""}
                      </span>
                    </Link>
                    {l.pct != null ? <Badge variant={l.pct >= 80 ? "success" : l.pct >= 50 ? "warning" : "destructive"}>{l.pct}%</Badge> : <Badge variant="outline">Sin datos</Badge>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Todavía no hay relevamientos de bioseguridad.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Puntos a mejorar más frecuentes</CardTitle>
              <CardDescription>En los últimos relevamientos.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {topFailures.length ? (
              <ul className="grid gap-2 text-sm">
                {topFailures.map(([k, n]) => (
                  <li key={k} className="flex items-start justify-between gap-2">
                    <span>{labels.get(k) ?? k}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular">{n}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Sin incumplimientos registrados.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 flex items-center gap-2 text-lg font-semibold">
        <BookOpen className="size-5 text-primary" /> Biblioteca
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {LIBRARY.map((a) => (
          <Link key={a.slug} href={`/biosecurity/${a.slug}`} className="group">
            <Card className="h-full transition-colors group-hover:border-primary/40">
              <CardContent className="grid gap-2 pt-5">
                <Badge variant="outline" className="w-fit">
                  {CATEGORY[a.category]}
                </Badge>
                <p className="font-medium group-hover:text-primary">{a.title}</p>
                <p className="text-sm text-muted-foreground">{a.summary}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Lista de verificación</h2>
      <Card>
        <CardContent className="grid gap-5 pt-6 md:grid-cols-2 xl:grid-cols-3">
          {BIOSECURITY_CHECKLIST.map((s) => (
            <div key={s.key}>
              <p className="mb-1.5 text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">{s.title}</p>
              <ul className="grid gap-1 text-sm">
                {s.items.map((i) => (
                  <li key={i.key} className="flex gap-2">
                    <span className="mt-2 size-1 shrink-0 rounded-full bg-primary" aria-hidden />
                    {i.label}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
