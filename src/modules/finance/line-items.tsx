"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, PackagePlus, Search, Trash2, Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatMoney, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { money } from "@/lib/validation/schemas";
import { searchProductOptionsAction, type ProductOption } from "@/modules/inventory/actions";

export interface Line {
  key: string;
  product_id: string | null;
  description: string;
  quantity: string;
  price: string;
  stock: number | null;
}

/** Convierte las líneas del editor al JSON que esperan las acciones (los importes se validan otra vez en el servidor). */
export function linesPayload(lines: Line[], mode: "sale" | "purchase") {
  return lines.map((l) => {
    const quantity = Number(l.quantity.replace(",", "."));
    const price = money().safeParse(l.price);
    const amount = price.success ? price.data : null;
    return mode === "sale"
      ? { product_id: l.product_id, description: l.product_id ? null : l.description, quantity, unit_price: amount }
      : { product_id: l.product_id, quantity, unit_cost: amount };
  });
}

export function linesTotal(lines: Line[]): number {
  return lines.reduce((acc, l) => {
    const q = Number(l.quantity.replace(",", "."));
    const p = money().safeParse(l.price);
    return acc + (Number.isFinite(q) && p.success && p.data !== null ? Math.round(q * p.data * 100) / 100 : 0);
  }, 0);
}

const asInput = (n: number) => (n ? String(n).replace(".", ",") : "");

/**
 * Líneas de una venta (producto del inventario o texto libre) o de una compra
 * (solo productos). En ventas avisa si la cantidad supera el stock.
 */
export function LineItemsEditor({ mode, lines, onChange, error }: { mode: "sale" | "purchase"; lines: Line[]; onChange: (lines: Line[]) => void; error?: string }) {
  const priceLabel = mode === "sale" ? "Precio unit." : "Costo unit.";
  const update = (key: string, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = (p: ProductOption | null) =>
    onChange([
      ...lines,
      {
        key: crypto.randomUUID(),
        product_id: p?.id ?? null,
        description: p ? p.name : "",
        quantity: "1",
        price: p ? asInput(mode === "sale" ? p.sale_price : p.purchase_price) : "",
        stock: p ? p.stock : null,
      },
    ]);

  return (
    <div className="grid gap-3">
      {lines.length ? (
        <ul className="grid gap-2">
          {lines.map((l) => {
            const qty = Number(l.quantity.replace(",", "."));
            const over = mode === "sale" && l.stock !== null && Number.isFinite(qty) && qty > l.stock;
            return (
              <li key={l.key} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_90px_130px_auto] sm:items-end">
                <div className="min-w-0">
                  {l.product_id ? (
                    <>
                      <p className="truncate text-sm font-medium">{l.description}</p>
                      {l.stock !== null ? <p className={cn("text-xs", over ? "text-destructive" : "text-muted-foreground")}>Stock: {formatNumber(l.stock)}</p> : null}
                    </>
                  ) : (
                    <Input aria-label="Descripción" placeholder="Ej.: colocación de templado" value={l.description} maxLength={160} onChange={(e) => update(l.key, { description: e.target.value })} />
                  )}
                </div>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Cant.
                  <Input inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} aria-invalid={over || undefined} />
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  {priceLabel}
                  <Input inputMode="decimal" value={l.price} onChange={(e) => update(l.key, { price: e.target.value })} />
                </label>
                <Button type="button" variant="ghost" size="icon" aria-label="Quitar línea" onClick={() => onChange(lines.filter((x) => x.key !== l.key))}>
                  <Trash2 />
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
          {mode === "sale" ? "Buscá un producto o agregá un ítem libre." : "Buscá los productos que llegaron."}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <ProductSearch onPick={add} />
        {mode === "sale" ? (
          <Button type="button" variant="outline" onClick={() => add(null)}>
            <Type /> Ítem libre
          </Button>
        ) : null}
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <p className="text-right text-lg font-semibold tabular">Total {formatMoney(linesTotal(lines))}</p>
    </div>
  );
}

function ProductSearch({ onPick }: { onPick: (p: ProductOption) => void }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<ProductOption[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    const h = setTimeout(async () => {
      setLoading(true);
      const r = await searchProductOptionsAction(query);
      setLoading(false);
      if (r.ok) {
        setOptions(r.data);
        setActive(0);
      }
    }, 250);
    return () => clearTimeout(h);
  }, [query, open]);

  const pick = (p: ProductOption) => {
    onPick(p);
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="relative w-full sm:w-80">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label="Buscar producto"
        placeholder="Buscar producto por nombre o SKU…"
        className="pl-9"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && options[active]) {
            e.preventDefault();
            pick(options[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {loading ? <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : null}
      {open ? (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
          {options.length === 0 && !loading ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">Sin resultados.</li>
          ) : (
            options.map((p, i) => (
              <li
                key={p.id}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p);
                }}
                className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm", i === active && "bg-accent")}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[p.sku, p.compatible].filter(Boolean).join(" · ") || "—"}</span>
                </span>
                <span className="shrink-0 text-right text-xs text-muted-foreground">
                  <PackagePlus className="ml-auto size-3.5" />
                  Stock {formatNumber(p.stock)}
                </span>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

/** Primer error de las líneas ("items.2.quantity" → "Línea 3: …") para mostrar debajo del editor. */
export function linesError(fieldErrors: Record<string, string[]>): string | undefined {
  const key = Object.keys(fieldErrors).find((k) => k === "items" || k.startsWith("items."));
  if (!key) return undefined;
  const idx = key.split(".")[1];
  const msg = fieldErrors[key]?.[0];
  return idx !== undefined ? `Línea ${Number(idx) + 1}: ${msg}` : msg;
}
