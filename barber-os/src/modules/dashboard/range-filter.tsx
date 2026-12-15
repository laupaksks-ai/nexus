import Link from "next/link";
import { CalendarRange } from "lucide-react";
import { RANGE_PRESETS, type DateRange } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** Filtro de fechas sin JavaScript: enlaces para los atajos y un formulario GET para el rango libre. */
export function RangeFilter({ range, metric }: { range: DateRange; metric: string }) {
  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
      <div className="grid grid-cols-4 rounded-lg border border-border bg-card/60 p-0.5 sm:inline-flex" role="group" aria-label="Período">
        {RANGE_PRESETS.map((p) => (
          <Link
            key={p.value}
            href={`/dashboard?range=${p.value}&metric=${metric}`}
            aria-current={range.preset === p.value ? "true" : undefined}
            className={cn(
              "pressable rounded-md px-3 py-1.5 text-center text-xs font-medium text-muted-foreground hover:text-foreground",
              range.preset === p.value && "bg-secondary text-foreground shadow-sm",
            )}
          >
            {p.label}
          </Link>
        ))}
      </div>
      <form action="/dashboard" className="flex flex-wrap items-center gap-1.5 text-xs">
        <CalendarRange className="size-3.5 text-muted-foreground" />
        <input type="hidden" name="metric" value={metric} />
        <label className="sr-only" htmlFor="from">
          Desde
        </label>
        <input id="from" type="date" name="from" defaultValue={range.from} className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card/60 px-2 text-xs [color-scheme:dark] sm:flex-none" />
        <span className="text-muted-foreground">a</span>
        <label className="sr-only" htmlFor="to">
          Hasta
        </label>
        <input id="to" type="date" name="to" defaultValue={range.to} className="h-8 min-w-0 flex-1 rounded-md border border-input bg-card/60 px-2 text-xs [color-scheme:dark] sm:flex-none" />
        <button type="submit" className="pressable h-8 rounded-md border border-border px-2.5 font-medium hover:bg-accent">
          Aplicar
        </button>
      </form>
    </div>
  );
}
