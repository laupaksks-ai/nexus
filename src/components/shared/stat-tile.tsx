import { cn } from "@/lib/utils";

/** Dato compacto (etiqueta + valor) para grillas de totales dentro de una tarjeta. Usar dentro de un <dl>. */
export function StatTile({ label, value, highlight = false, valueClassName }: { label: string; value: string; highlight?: boolean; valueClassName?: string }) {
  return (
    <div className={cn("rounded-lg p-3", highlight ? "border border-primary/30 bg-primary/10" : "bg-muted/40")}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("font-semibold tabular", valueClassName)}>{value}</dd>
    </div>
  );
}
