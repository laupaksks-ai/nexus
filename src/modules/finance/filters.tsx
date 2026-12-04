"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTransition } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { Category } from "@/types/domain";

export function FinanceFilters({
  categories,
  values,
}: {
  categories: Category[];
  values: { from?: string; to?: string; type?: string; category?: string; q?: string };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const active = Object.values(values).some(Boolean);

  return (
    <form
      className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_150px_150px_150px_180px_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const params = new URLSearchParams();
        for (const [k, v] of fd.entries()) if (typeof v === "string" && v) params.set(k, v);
        start(() => router.push(`${pathname}?${params.toString()}`));
      }}
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input name="q" placeholder="Buscar descripción…" defaultValue={values.q} className="pl-9" aria-label="Buscar" />
      </div>
      <Input name="from" type="date" defaultValue={values.from} aria-label="Desde" />
      <Input name="to" type="date" defaultValue={values.to} aria-label="Hasta" />
      <NativeSelect name="type" defaultValue={values.type ?? ""} aria-label="Tipo">
        <option value="">Todos</option>
        <option value="income">Ingresos</option>
        <option value="expense">Gastos</option>
      </NativeSelect>
      <NativeSelect name="category" defaultValue={values.category ?? ""} aria-label="Categoría">
        <option value="">Todas las categorías</option>
        {categories
          .filter((c) => c.kind !== "product")
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.kind === "income" ? "↑" : "↓"} {c.name}
            </option>
          ))}
      </NativeSelect>
      <div className="flex gap-2">
        <Button type="submit" variant="secondary" disabled={pending} className="flex-1">
          {pending ? <Loader2 className="animate-spin" /> : null}
          Filtrar
        </Button>
        {active ? (
          <Button type="button" variant="ghost" size="icon" aria-label="Limpiar filtros" onClick={() => start(() => router.push(pathname))}>
            <X />
          </Button>
        ) : null}
      </div>
    </form>
  );
}
