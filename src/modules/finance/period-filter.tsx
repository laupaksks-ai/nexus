import Link from "next/link";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilterForm } from "@/components/shared/filter-form";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PERIOD_PRESETS, type Period } from "./period";

/**
 * Selector de período: atajos (hoy, este mes…) y rango libre. `keep` son
 * otros filtros de la página que se conservan al cambiar el período.
 */
export function PeriodFilter({ basePath, period, keep = {} }: { basePath: string; period: Period; keep?: Record<string, string | undefined> }) {
  const kept = Object.entries(keep).filter((e): e is [string, string] => Boolean(e[1]));
  const href = (preset: string) => {
    const sp = new URLSearchParams(kept);
    if (preset !== "month") sp.set("period", preset);
    return `${basePath}${sp.size ? `?${sp}` : ""}`;
  };
  return (
    <div className="mb-4 grid gap-2">
      <nav aria-label="Período" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {PERIOD_PRESETS.map((p) => {
          const active = period.preset === p.key;
          return (
            <Link
              key={p.key}
              href={href(p.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors",
                active ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
            </Link>
          );
        })}
      </nav>
      <FilterForm action={basePath} className="flex flex-wrap items-end gap-2">
        {kept.map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="grid gap-1 text-xs text-muted-foreground">
          Desde
          <Input type="date" name="from" defaultValue={period.from} className="w-40" required />
        </label>
        <label className="grid gap-1 text-xs text-muted-foreground">
          Hasta
          <Input type="date" name="to" defaultValue={period.to} className="w-40" required />
        </label>
        <Button type="submit" variant="outline">
          <CalendarRange /> Aplicar
        </Button>
        <p className="w-full text-xs text-muted-foreground sm:ml-auto sm:w-auto sm:self-center">
          {period.from === period.to ? formatDate(period.from, "long") : `${formatDate(period.from)} al ${formatDate(period.to)}`} · {period.days} {period.days === 1 ? "día" : "días"}
        </p>
      </FilterForm>
    </div>
  );
}
