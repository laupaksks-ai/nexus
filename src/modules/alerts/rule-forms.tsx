"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { useServerAction } from "@/hooks/use-server-action";
import { ALERT_SEVERITY } from "@/lib/labels";
import { reviewClinicalRuleAction, updateRuleAction } from "@/modules/alerts/rule-actions";
import type { AlertRule, AlertSeverity } from "@/types/domain";

const PARAM_LABELS: Record<string, string> = {
  days: "Días",
  critical_after_days: "Pasa a crítica tras (días)",
  count: "Cantidad mínima",
  max: "Condición corporal máxima (1–5)",
};

export function RuleEditor({ rule, canEdit }: { rule: AlertRule; canEdit: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(rule.enabled);
  const [severity, setSeverity] = useState<AlertSeverity>(rule.severity);
  const [params, setParams] = useState<Record<string, number>>(rule.params);
  const [reviewing, setReviewing] = useState(false);
  const [reviewer, setReviewer] = useState({ name: "", license: "", confirm: false });
  const save = useServerAction(updateRuleAction, { onSuccess: () => router.refresh() });
  const review = useServerAction(reviewClinicalRuleAction, {
    onSuccess: () => {
      setReviewing(false);
      router.refresh();
    },
  });
  const clinical = rule.category === "clinical";
  const paramsChanged = JSON.stringify(params) !== JSON.stringify(rule.params);
  const dirty = enabled !== rule.enabled || severity !== rule.severity || paramsChanged;
  const needsReview = clinical && enabled && (!rule.reviewed_at || paramsChanged);

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} disabled={!canEdit} onChange={(e) => setEnabled(e.target.checked)} className="size-4 accent-[var(--primary)]" />
          Activa
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Nivel
          <NativeSelect value={severity} disabled={!canEdit} onChange={(e) => setSeverity(e.target.value as AlertSeverity)} className="h-8 w-auto">
            {(Object.keys(ALERT_SEVERITY) as AlertSeverity[]).map((s) => (
              <option key={s} value={s}>
                {ALERT_SEVERITY[s].label}
              </option>
            ))}
          </NativeSelect>
        </label>
        {Object.keys(rule.params).map((k) => (
          <label key={k} className="grid gap-1 text-xs text-muted-foreground">
            {PARAM_LABELS[k] ?? k}
            <Input
              type="number"
              inputMode="numeric"
              min={k === "max" ? 1 : 0}
              max={k === "max" ? 5 : 3650}
              value={params[k] ?? ""}
              disabled={!canEdit}
              onChange={(e) => setParams({ ...params, [k]: Number(e.target.value) })}
              className="h-8 w-28"
            />
          </label>
        ))}
        {canEdit && !needsReview ? (
          <Button size="sm" variant="secondary" disabled={!dirty || save.pending} onClick={() => void save.run(rule.id, { enabled, severity, params })}>
            Guardar
          </Button>
        ) : null}
      </div>
      {clinical && canEdit && (needsReview || reviewing) ? (
        <div className="grid gap-3 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3">
          <p className="flex items-center gap-2 text-sm font-medium">
            <ShieldCheck className="size-4 text-amber-300" /> Revisión de un profesional veterinario
          </p>
          <p className="text-xs text-muted-foreground">
            Este criterio genera alertas sanitarias automáticas. Registrá quién lo revisó y aprobó con estos umbrales. Si los umbrales cambian, la revisión caduca.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input aria-label="Nombre del profesional" placeholder="Nombre y apellido" value={reviewer.name} onChange={(e) => setReviewer({ ...reviewer, name: e.target.value })} maxLength={160} />
            <Input aria-label="Matrícula" placeholder="Matrícula profesional" value={reviewer.license} onChange={(e) => setReviewer({ ...reviewer, license: e.target.value })} maxLength={60} />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={reviewer.confirm} onChange={(e) => setReviewer({ ...reviewer, confirm: e.target.checked })} className="mt-0.5 size-4 accent-[var(--primary)]" />
            Confirmo que el profesional revisó y aprobó este criterio y sus umbrales.
          </label>
          {review.fieldErrors.name || review.fieldErrors.license || review.fieldErrors.confirm ? (
            <p className="text-xs text-destructive">{review.fieldErrors.name?.[0] ?? review.fieldErrors.license?.[0] ?? review.fieldErrors.confirm?.[0]}</p>
          ) : null}
          <div className="flex gap-2">
            <Button size="sm" disabled={review.pending} onClick={() => void review.run(rule.id, { ...reviewer, severity, params })}>
              Registrar revisión y activar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setReviewing(false);
                setEnabled(rule.enabled);
                setParams(rule.params);
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : clinical && canEdit && rule.reviewed_at ? (
        <div>
          <Button size="sm" variant="ghost" onClick={() => setReviewing(true)}>
            Registrar nueva revisión
          </Button>
        </div>
      ) : null}
    </div>
  );
}
