import { AlertTriangle, Biohazard, HelpCircle, ShieldCheck, Stethoscope } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { URGENCY } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { Urgency } from "@/types/domain";

/** Resultado guardado en ai_analyses.result (ver server/intelligence.ts). */
export interface AnalysisData {
  summary: string;
  observed_signs: string[];
  hypotheses: { name: string; rationale: string }[];
  risks: { risk: string; level: "low" | "moderate" | "high" }[];
  zoonotic_risk: boolean;
  zoonotic_note: string;
  preventive_measures: string[];
  biosecurity_measures: string[];
  vet_indications: string[];
  questions: string[];
  urgency: Urgency;
  urgency_reason: string;
  suggested_title: string;
  limitations: string;
  pharma_removed?: number;
}

const URGENCY_STYLE: Record<Urgency, string> = {
  emergency: "border-destructive/50 bg-destructive/10",
  urgent: "border-amber-400/50 bg-amber-400/10",
  priority: "border-sky-400/40 bg-sky-400/5",
  routine: "border-border bg-card",
};
const RISK_LEVEL = { low: { label: "Bajo", variant: "secondary" }, moderate: { label: "Moderado", variant: "warning" }, high: { label: "Alto", variant: "destructive" } } as const;

function List({ items }: { items: string[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">—</p>;
  return (
    <ul className="grid gap-1.5 text-sm">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2">
          <span className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground" aria-hidden />
          {t}
        </li>
      ))}
    </ul>
  );
}

export function AiDisclaimer({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      VETGUARD Intelligence es una herramienta de orientación basada en IA. No es un profesional veterinario, no emite diagnósticos y no indica medicamentos ni dosis. Las
      hipótesis son orientativas y educativas. Ante cualquier duda o signo grave, consultá a un profesional veterinario.
    </p>
  );
}

export function AnalysisView({ data }: { data: AnalysisData }) {
  const u = URGENCY[data.urgency];
  return (
    <div className="grid gap-4">
      <div role={data.urgency === "emergency" || data.urgency === "urgent" ? "alert" : undefined} className={cn("rounded-xl border p-4", URGENCY_STYLE[data.urgency])}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={u.variant}>{u.label}</Badge>
          <p className="font-semibold">{u.description}</p>
        </div>
        <p className="mt-1 text-sm">{data.urgency_reason}</p>
        {data.vet_indications.length ? (
          <div className="mt-3">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">
              <Stethoscope className="size-3.5" /> Requiere evaluación veterinaria
            </p>
            <List items={data.vet_indications} />
          </div>
        ) : null}
      </div>

      {data.zoonotic_risk ? (
        <div className="rounded-xl border border-amber-400/40 bg-amber-400/5 p-4">
          <p className="flex items-center gap-2 font-medium">
            <Biohazard className="size-4 text-amber-300" /> Posible riesgo para personas
          </p>
          <p className="mt-1 text-sm">{data.zoonotic_note}</p>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Signos observados</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-sm text-muted-foreground">{data.summary}</p>
            <div className="flex flex-wrap gap-1">
              {data.observed_signs.map((s) => (
                <Badge key={s} variant="outline">
                  {s}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Hipótesis orientativas</CardTitle>
              <p className="text-xs text-muted-foreground">Con fines educativos. No constituyen un diagnóstico.</p>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            {data.hypotheses.length ? (
              data.hypotheses.map((h, i) => (
                <div key={i}>
                  <p className="text-sm font-medium">{h.name}</p>
                  <p className="text-sm text-muted-foreground">{h.rationale}</p>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No hay información suficiente para orientar.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-amber-300" /> Riesgos
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {data.risks.map((r, i) => (
                <li key={i} className="flex items-start justify-between gap-3">
                  <span>{r.risk}</span>
                  <Badge variant={RISK_LEVEL[r.level].variant}>{RISK_LEVEL[r.level].label}</Badge>
                </li>
              ))}
              {!data.risks.length ? <li className="text-muted-foreground">—</li> : null}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" /> Medidas preventivas y de bioseguridad
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <List items={data.preventive_measures} />
            {data.biosecurity_measures.length ? (
              <>
                <p className="text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">Bioseguridad</p>
                <List items={data.biosecurity_measures} />
              </>
            ) : null}
          </CardContent>
        </Card>
      </div>

      {data.questions.length ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HelpCircle className="size-4 text-sky-300" /> Información que ayudaría a orientar
            </CardTitle>
          </CardHeader>
          <CardContent>
            <List items={data.questions} />
          </CardContent>
        </Card>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Limitaciones: {data.limitations}
        {data.pharma_removed ? ` Se omitieron ${data.pharma_removed} fragmento(s) con indicaciones farmacológicas.` : ""}
      </p>
      <AiDisclaimer />
    </div>
  );
}
