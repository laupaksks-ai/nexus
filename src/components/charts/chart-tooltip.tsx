"use client";

/** Shared tooltip body: values in text ink; a colored swatch carries identity. */
export function ChartTooltip({
  active,
  label,
  rows,
}: {
  active?: boolean;
  label?: string;
  rows: { name: string; value: string; color?: string; muted?: boolean }[];
}) {
  if (!active || rows.length === 0) return null;
  return (
    <div className="min-w-44 rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
      {label ? <p className="mb-1.5 font-medium text-foreground">{label}</p> : null}
      <div className="grid gap-1">
        {rows.map((r) => (
          <div key={r.name} className="flex items-center gap-2">
            {r.color ? <span className="size-2 rounded-sm" style={{ background: r.color }} /> : null}
            <span className={r.muted ? "text-muted-foreground" : "text-muted-foreground"}>{r.name}</span>
            <span className="ml-auto pl-3 font-medium text-foreground tabular">{r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: { name: string; color: string; dashed?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <span
            className="inline-block h-2 w-3 rounded-sm"
            style={i.dashed ? { border: `1.5px dashed ${i.color}`, background: "transparent" } : { background: i.color }}
          />
          {i.name}
        </li>
      ))}
    </ul>
  );
}
