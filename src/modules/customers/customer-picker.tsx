"use client";

import { useEffect, useId, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { searchCustomerOptionsAction, type CustomerOption } from "./actions";

/**
 * Selector de cliente con búsqueda (nombre o teléfono en cualquier formato).
 * Guarda el id elegido en un input oculto `name` para enviarlo con el formulario.
 */
export function CustomerPicker({
  name,
  value,
  onChange,
  excludeId,
  placeholder = "Buscar por nombre o teléfono…",
  autoFocus,
  id,
}: {
  name: string;
  value: { id: string; full_name: string; phone?: string | null } | null;
  onChange: (value: CustomerOption | null) => void;
  excludeId?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** id del campo de búsqueda, para asociarle una etiqueta. */
  id?: string;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<CustomerOption[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!open) return;
    const handle = setTimeout(async () => {
      setLoading(true);
      const r = await searchCustomerOptionsAction(query);
      setLoading(false);
      if (r.ok) {
        setOptions(r.data.filter((o) => o.id !== excludeId));
        setActive(0);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [query, open, excludeId]);

  if (value) {
    return (
      <div className="flex h-9 items-center justify-between gap-2 rounded-lg border border-input bg-background/60 pl-3 pr-1 text-sm">
        <input type="hidden" name={name} value={value.id} />
        <span className="truncate">
          <span className="font-medium">{value.full_name}</span>
          {value.phone ? <span className="text-muted-foreground"> · {value.phone}</span> : null}
        </span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Quitar cliente" onClick={() => onChange(null)}>
          <X />
        </Button>
      </div>
    );
  }

  const choose = (o: CustomerOption) => {
    onChange(o);
    setOpen(false);
    setQuery("");
  };

  return (
    <div className="relative">
      <input type="hidden" name={name} value="" />
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        className="pl-9"
        value={query}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && options[active]) {
            e.preventDefault();
            choose(options[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open ? (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
          {loading && options.length === 0 ? (
            <li className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Buscando…
            </li>
          ) : options.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground">Sin resultados.</li>
          ) : (
            options.map((o, i) => (
              <li
                key={o.id}
                role="option"
                aria-selected={i === active}
                className={cn("cursor-pointer rounded-md px-3 py-2 text-sm", i === active && "bg-accent")}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(o);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <span className="font-medium">{o.full_name}</span>
                {o.phone ? <span className="text-muted-foreground"> · {o.phone}</span> : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
