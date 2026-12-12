import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { formatDateIn } from "@/lib/format";
import { BEHAVIOR, FEEDING, GENERAL_STATE } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { Inspection } from "@/types/domain";

const STATE_RANK: Record<string, number> = { good: 3, fair: 2, poor: 1, critical: 0 };

/**
 * Comparación de inspecciones sucesivas de un mismo animal: muestra la evolución
 * de los parámetros registrados. Es descriptiva: no interpreta clínicamente.
 */
export function InspectionComparison({ inspections, tz }: { inspections: Inspection[]; tz?: string }) {
  const list = inspections.filter((i) => !i.voided_at).slice(0, 6).reverse();
  if (list.length < 2) return <p className="text-sm text-muted-foreground">Se necesitan al menos dos inspecciones vigentes para comparar la evolución.</p>;
  const first = list[0];
  const last = list[list.length - 1];

  const trend = (a: number | null | undefined, b: number | null | undefined, higherIsBetter = true) => {
    if (a == null || b == null || a === b) return <Minus className="size-3.5 text-muted-foreground" aria-label="sin cambios" />;
    const up = b > a;
    const good = up === higherIsBetter;
    const Icon = up ? ArrowUpRight : ArrowDownRight;
    return <Icon className={cn("size-3.5", good ? "text-success" : "text-warning")} aria-label={up ? "aumentó" : "disminuyó"} />;
  };

  const rows: { label: string; value: (i: Inspection) => string; trend?: React.ReactNode }[] = [
    {
      label: "Condición corporal (1–5)",
      value: (i) => (i.body_condition != null ? String(i.body_condition) : "—"),
      trend: trend(first.body_condition, last.body_condition),
    },
    { label: "Temperatura (°C)", value: (i) => (i.temperature_c != null ? String(i.temperature_c) : "—") },
    {
      label: "Estado general",
      value: (i) => (i.general_state ? GENERAL_STATE[i.general_state].label : "—"),
      trend: trend(first.general_state ? STATE_RANK[first.general_state] : null, last.general_state ? STATE_RANK[last.general_state] : null),
    },
    { label: "Comportamiento", value: (i) => (i.behavior ? BEHAVIOR[i.behavior] : "—") },
    { label: "Alimentación", value: (i) => (i.feeding ? FEEDING[i.feeding] : "—") },
    { label: "Signos registrados", value: (i) => (i.clinical_signs.length ? i.clinical_signs.join(", ") : "Ninguno") },
  ];

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">Evolución de las últimas inspecciones</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Parámetro</th>
            {list.map((i) => (
              <th key={i.id} className="px-2 py-2 font-medium tabular">
                {formatDateIn(i.performed_at, tz)}
              </th>
            ))}
            <th className="py-2 pl-2 font-medium">Evolución</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-b border-border/60 last:border-0">
              <th scope="row" className="py-2 pr-3 text-left font-normal text-muted-foreground">
                {r.label}
              </th>
              {list.map((i, idx) => {
                const v = r.value(i);
                const changed = idx > 0 && v !== r.value(list[idx - 1]);
                return (
                  <td key={i.id} className={cn("px-2 py-2 tabular", changed && "font-medium text-foreground")}>
                    {v}
                  </td>
                );
              })}
              <td className="py-2 pl-2">{r.trend ?? null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted-foreground">En negrita, los valores que cambiaron respecto de la inspección anterior. La interpretación clínica corresponde a un profesional veterinario.</p>
    </div>
  );
}
