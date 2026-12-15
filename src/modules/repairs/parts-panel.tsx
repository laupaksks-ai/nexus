"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Package, Plus, Search, Undo2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { searchProductOptionsAction, type ProductOption } from "@/modules/inventory/actions";
import { addRepairPartAction, removeRepairPartAction } from "./actions";

export interface PartRow {
  id: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_cost: number;
  unit_price: number;
  reverted_at: string | null;
}

export function PartsPanel({ orderId, parts, editable, showCosts, canUseInventory }: { orderId: string; parts: PartRow[]; editable: boolean; showCosts: boolean; canUseInventory: boolean }) {
  const router = useRouter();
  const active = parts.filter((p) => !p.reverted_at);
  const reverted = parts.filter((p) => p.reverted_at);
  const totalPrice = active.reduce((s, p) => s + p.quantity * p.unit_price, 0);
  const totalCost = active.reduce((s, p) => s + p.quantity * p.unit_cost, 0);

  return (
    <div className="grid gap-3">
      {active.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin repuestos cargados.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {active.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate font-medium">{p.description}</p>
                <p className="text-xs text-muted-foreground">
                  {formatNumber(p.quantity)} × {formatMoney(p.unit_price)}
                  {showCosts ? ` · costo ${formatMoney(p.unit_cost)}` : ""} · {p.product_id ? "de inventario" : "externo"}
                </p>
              </div>
              {editable ? (
                p.product_id ? (
                  <ConfirmAction
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${p.description}`}>
                        <Undo2 />
                      </Button>
                    }
                    title="¿Quitar repuesto?"
                    description="Se quita de la orden y vuelve al stock con su costo original. Queda registrado en los movimientos de inventario."
                    confirmLabel="Quitar y devolver al stock"
                    action={() => removeRepairPartAction(orderId, p.id, true)}
                    onDone={() => router.refresh()}
                  />
                ) : (
                  <ConfirmAction
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${p.description}`}>
                        <Undo2 />
                      </Button>
                    }
                    title="¿Quitar repuesto externo?"
                    description="Se quita de la orden y deja de sumar al costo de materiales."
                    confirmLabel="Quitar"
                    action={() => removeRepairPartAction(orderId, p.id, false)}
                    onDone={() => router.refresh()}
                  />
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {active.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Total repuestos: <span className="font-medium text-foreground">{formatMoney(totalPrice)}</span>
          {showCosts ? ` · costo ${formatMoney(totalCost)}` : ""}
        </p>
      ) : null}
      {reverted.length > 0 ? (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Repuestos quitados ({reverted.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {reverted.map((p) => (
              <li key={p.id} className="line-through">
                {formatNumber(p.quantity)} × {p.description}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {editable ? <AddPartDialog orderId={orderId} canUseInventory={canUseInventory} /> : null}
    </div>
  );
}

function AddPartDialog({ orderId, canUseInventory }: { orderId: string; canUseInventory: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"stock" | "external">(canUseInventory ? "stock" : "external");
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<ProductOption[]>([]);
  const [product, setProduct] = useState<ProductOption | null>(null);
  const { run, pending, fieldErrors } = useServerAction(addRepairPartAction.bind(null, orderId));

  useEffect(() => {
    if (!open || mode !== "stock" || product) return;
    const h = setTimeout(async () => {
      const r = await searchProductOptionsAction(query);
      if (r.ok) setOptions(r.data);
    }, 250);
    return () => clearTimeout(h);
  }, [query, open, mode, product]);

  const reset = () => {
    setProduct(null);
    setQuery("");
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="w-fit">
          <Plus /> Agregar repuesto
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Agregar repuesto</DialogTitle>
          <DialogDescription>Los repuestos del inventario se descuentan del stock en el momento. Si no alcanza, no se agregan.</DialogDescription>
        </DialogHeader>
        {canUseInventory ? (
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted/40 p-1 text-sm" role="tablist">
            {(["stock", "external"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  reset();
                }}
                className={cn("rounded-md px-3 py-1.5", mode === m ? "bg-background shadow-sm" : "text-muted-foreground")}
              >
                {m === "stock" ? "Del inventario" : "Externo / sin stock"}
              </button>
            ))}
          </div>
        ) : null}
        <form
          noValidate
          className="grid gap-3"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) {
              setOpen(false);
              reset();
              router.refresh();
            }
          }}
        >
          {mode === "stock" ? (
            product ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm">
                <input type="hidden" name="product_id" value={product.id} />
                <div>
                  <p className="font-medium">{product.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Stock {formatNumber(product.stock)} · precio {formatMoney(product.sale_price)}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={reset}>
                  Cambiar
                </Button>
              </div>
            ) : (
              <div className="grid gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre, SKU o modelo compatible" className="pl-9" autoFocus />
                </div>
                <ul className="max-h-56 overflow-auto rounded-lg border border-border">
                  {options.length === 0 ? (
                    <li className="px-3 py-2 text-sm text-muted-foreground">Sin resultados.</li>
                  ) : (
                    options.map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          disabled={o.stock <= 0}
                          onClick={() => setProduct(o)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{o.name}</span>
                            <span className="text-xs text-muted-foreground">{[o.sku, o.compatible].filter(Boolean).join(" · ")}</span>
                          </span>
                          <Badge variant={o.stock > 0 ? "secondary" : "destructive"}>
                            <Package /> {formatNumber(o.stock)}
                          </Badge>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
                {fieldErrors.description ? <p className="text-xs text-destructive">Elegí un producto.</p> : null}
              </div>
            )
          ) : (
            <FormField label="Descripción" htmlFor="description" error={fieldErrors.description}>
              <Input id="description" name="description" maxLength={160} placeholder="Módulo comprado a proveedor, etc." />
            </FormField>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label="Cantidad" htmlFor="quantity" error={fieldErrors.quantity}>
              <Input id="quantity" name="quantity" inputMode="decimal" defaultValue="1" />
            </FormField>
            <FormField label="Precio al cliente (c/u)" htmlFor="unit_price" error={fieldErrors.unit_price} hint={mode === "stock" ? "Vacío = precio de lista" : undefined}>
              <Input id="unit_price" name="unit_price" inputMode="decimal" />
            </FormField>
            {mode === "external" ? (
              <FormField label="Costo de compra (c/u)" htmlFor="unit_cost" error={fieldErrors.unit_cost} hint="Para calcular la ganancia real.">
                <Input id="unit_cost" name="unit_cost" inputMode="decimal" />
              </FormField>
            ) : null}
          </div>
          <SubmitButton pending={pending} disabled={mode === "stock" && !product}>
            Agregar
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
