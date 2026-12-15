import { formatMoney } from "@/lib/format";

/**
 * Barras horizontales de una sola serie (magnitud): etiqueta y monto siempre
 * visibles, así la barra no lleva el dato sola.
 */
export function BarList({ rows, empty }: { rows: { label: string; amount: number; hint?: string }[]; empty: string }) {
  if (rows.length === 0) return <p className="py-4 text-sm text-muted-foreground">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return (
    <ul className="grid gap-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid gap-1 text-sm">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate">
              {r.label}
              {r.hint ? <span className="ml-1.5 text-xs text-muted-foreground">{r.hint}</span> : null}
            </span>
            <span className="font-medium tabular">{formatMoney(r.amount)}</span>
          </div>
          <span className="h-2 overflow-hidden rounded-full bg-muted">
            <span className="nx-bar-grow block h-full origin-left rounded-full" style={{ width: `${(r.amount / max) * 100}%`, background: "#338ced" }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
