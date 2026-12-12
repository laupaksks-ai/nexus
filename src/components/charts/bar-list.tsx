import { cn } from "@/lib/utils";

/** Horizontal magnitude bars (single hue), labels and values in text ink. */
export function BarList({
  items,
  format,
  className,
  emptyText = "Sin datos en el período.",
}: {
  items: { key: string; label: string; value: number; hint?: string }[];
  format: (v: number) => string;
  className?: string;
  emptyText?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 0);
  if (items.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ul className={cn("grid gap-2.5", className)}>
      {items.map((i, n) => (
        <li key={i.key} className="group" title={`${i.label}: ${format(i.value)}${i.hint ? ` · ${i.hint}` : ""}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{i.label}</span>
            <span className="shrink-0 font-medium tabular">{format(i.value)}</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="vg-bar-grow h-full origin-left rounded-full bg-[#338ced] transition-[width] duration-500 group-hover:brightness-125"
              style={{ width: `${max > 0 ? Math.max((i.value / max) * 100, 2) : 0}%`, animationDelay: `${Math.min(n, 8) * 45}ms` }}
            />
          </div>
          {i.hint ? <p className="mt-1 text-xs text-muted-foreground">{i.hint}</p> : null}
        </li>
      ))}
    </ul>
  );
}
