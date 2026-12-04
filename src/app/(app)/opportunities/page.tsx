import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, CheckCircle2, CircleAlert, Lightbulb, SlidersHorizontal, TrendingUp, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { detectOpportunities, KIND_LABELS, type Severity } from "@/lib/analytics/opportunities";
import { requireOrg } from "@/lib/auth/session";
import { loadDataset } from "@/server/dataset";

export const metadata: Metadata = { title: "Oportunidades" };

const SEVERITY: Record<Severity, { label: string; variant: "destructive" | "warning" | "success" | "secondary"; icon: typeof TriangleAlert }> = {
  high: { label: "Prioridad alta", variant: "destructive", icon: TriangleAlert },
  medium: { label: "Atención", variant: "warning", icon: CircleAlert },
  positive: { label: "Oportunidad", variant: "success", icon: TrendingUp },
  low: { label: "Sugerencia", variant: "secondary", icon: Lightbulb },
};

const pct = (v: unknown, def: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 500 ? n / 100 : def;
};

export default async function OpportunitiesPage({ searchParams }: PageProps<"/opportunities">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const opts = {
    lowMarginThreshold: pct(sp.margin, 0.2),
    demandGrowthThreshold: pct(sp.growth, 0.25),
    expenseIncreaseThreshold: pct(sp.expense, 0.3),
  };
  const ds = await loadDataset(ctx);
  const items = detectOpportunities(ds, opts);

  return (
    <>
      <PageHeader
        title="Detector de oportunidades"
        description="Recomendaciones generadas con reglas transparentes sobre tus datos. Cada una muestra las cifras que la respaldan."
        actions={
          <Button asChild variant="outline">
            <Link href="/ai?q=Analizá las oportunidades detectadas y priorizá 3 acciones concretas">
              <Lightbulb /> Pedir un plan a NEXUS AI
            </Link>
          </Button>
        }
      />

      <Card className="mb-4 px-5 py-4">
        <form action="/opportunities" className="flex flex-col gap-3 lg:flex-row lg:items-end">
          <div className="flex items-center gap-2 text-sm font-medium">
            <SlidersHorizontal className="size-4 text-primary" /> Umbrales
          </div>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Margen bajo (%)
            <Input name="margin" type="number" min="1" max="100" defaultValue={Math.round(opts.lowMarginThreshold * 100)} className="w-32" />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Crecimiento de demanda (%)
            <Input name="growth" type="number" min="1" max="400" defaultValue={Math.round(opts.demandGrowthThreshold * 100)} className="w-32" />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">
            Aumento de gasto (%)
            <Input name="expense" type="number" min="1" max="400" defaultValue={Math.round(opts.expenseIncreaseThreshold * 100)} className="w-32" />
          </label>
          <Button type="submit" variant="secondary">
            Recalcular
          </Button>
        </form>
      </Card>

      {items.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="No se detectaron oportunidades ni alertas"
          description="Con los datos actuales no hay señales relevantes. A medida que registres más ventas, gastos y clientes, el detector tendrá más información."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map((o, idx) => {
            const sev = SEVERITY[o.severity];
            return (
              <Card key={o.id} className="gap-3 px-5 animate-fade-up" style={{ animationDelay: `${Math.min(idx, 8) * 40}ms` }}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={sev.variant}>
                    <sev.icon /> {sev.label}
                  </Badge>
                  <Badge variant="outline">{KIND_LABELS[o.kind]}</Badge>
                </div>
                <div>
                  <h2 className="font-semibold leading-snug">{o.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{o.summary}</p>
                </div>
                <details className="group rounded-lg border border-border/70 bg-background/40 text-sm" open={idx < 2}>
                  <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Datos que la respaldan</summary>
                  <dl className="grid gap-1 px-3 pb-3">
                    {o.evidence.map((e) => (
                      <div key={e.label} className="flex justify-between gap-4">
                        <dt className="truncate text-muted-foreground">{e.label}</dt>
                        <dd className="text-right font-medium tabular">{e.value}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
                <p className="flex items-start gap-2 text-sm">
                  <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" />
                  {o.recommendation}
                </p>
                {o.href ? (
                  <Button asChild variant="ghost" size="sm" className="w-fit">
                    <Link href={o.href}>
                      Ver detalle <ArrowRight />
                    </Link>
                  </Button>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
