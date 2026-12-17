"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FilterForm } from "@/components/shared/filter-form";
import { PERIODS, type Range } from "@/lib/dates";

/** Filtro de período: Hoy, Ayer, 7 días, 30 días, mes actual, mes anterior o rango propio. */
export function PeriodFilter({ basePath, range, extra }: { basePath: string; range: Range; extra?: Record<string, string | undefined> }) {
  const [period, setPeriod] = useState<string>(range.key);
  return (
    <FilterForm action={basePath} className="flex flex-wrap items-end gap-2">
      {Object.entries(extra ?? {}).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <div className="grid gap-1">
        <label htmlFor="period" className="text-xs text-muted-foreground">
          Período
        </label>
        <NativeSelect
          id="period"
          name="period"
          value={period}
          className="min-w-44"
          onChange={(e) => {
            setPeriod(e.target.value);
            // "Personalizado" espera a que se elijan las fechas antes de buscar.
            if (e.target.value === "custom") e.stopPropagation();
          }}
        >
          {PERIODS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {period === "custom" ? (
        <>
          <div className="grid gap-1">
            <label htmlFor="from" className="text-xs text-muted-foreground">
              Desde
            </label>
            <Input id="from" type="date" name="from" defaultValue={range.from} required />
          </div>
          <div className="grid gap-1">
            <label htmlFor="to" className="text-xs text-muted-foreground">
              Hasta
            </label>
            <Input id="to" type="date" name="to" defaultValue={range.to} required />
          </div>
          <Button type="submit" variant="secondary">
            Aplicar
          </Button>
        </>
      ) : null}
    </FilterForm>
  );
}
