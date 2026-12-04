"use client";

import { useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney, formatNumber, PAYMENT_METHOD_LABELS } from "@/lib/format";
import { todayISO } from "@/lib/utils";
import { createSaleAction } from "@/modules/sales/actions";

export interface SaleProduct {
  id: string;
  name: string;
  sku: string | null;
  sale_price: number;
  stock: number;
  unit: string;
}

interface Line {
  key: number;
  productId: string;
  quantity: string;
  price: string;
}

let seq = 0;

export function NewSaleDialog({
  trigger,
  products,
  customers,
  currency,
}: {
  trigger: ReactNode;
  products: SaleProduct[];
  customers: { id: string; name: string }[];
  currency: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const wantOpen = params.get("new") === "1";
  const [open, setOpen] = useState(wantOpen);
  // Open when navigated to ?new=1 (adjust state during render, no effect).
  const [prevWantOpen, setPrevWantOpen] = useState(wantOpen);
  if (wantOpen !== prevWantOpen) {
    setPrevWantOpen(wantOpen);
    if (wantOpen) setOpen(true);
  }
  const [lines, setLines] = useState<Line[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [discount, setDiscount] = useState("0");
  const [method, setMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const reset = () => {
    setLines([]);
    setCustomerId("");
    setDiscount("0");
    setNotes("");
    setDate(todayISO());
  };
  const close = (v: boolean) => {
    setOpen(v);
    if (!v && params.get("new")) router.replace(pathname);
  };
  const { run, pending, fieldErrors } = useServerAction(createSaleAction, {
    onSuccess: () => {
      reset();
      close(false);
    },
  });

  const addLine = (productId = products[0]?.id ?? "") => {
    const p = byId.get(productId);
    setLines((l) => [...l, { key: ++seq, productId, quantity: "1", price: p ? String(p.sale_price) : "" }]);
  };
  const update = (key: number, patch: Partial<Line>) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const subtotal = lines.reduce((a, l) => a + (Number(l.quantity) || 0) * (Number(l.price) || 0), 0);
  const total = Math.max(subtotal - (Number(discount) || 0), 0);
  const problems = lines.filter((l) => {
    const p = byId.get(l.productId);
    return !p || !(Number(l.quantity) > 0) || Number(l.quantity) > p.stock;
  });
  const money = (n: number) => formatMoney(n, currency);

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        close(v);
        if (v && lines.length === 0 && products.length > 0) addLine();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Nueva venta</DialogTitle>
          <DialogDescription>Al confirmar se descuenta el stock y se registra el ingreso en Finanzas, en una única operación.</DialogDescription>
        </DialogHeader>
        {products.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hay productos activos con los que vender. Creá productos en Inventario.</p>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void run({
                customer_id: customerId || null,
                sale_date: date,
                discount: Number(discount) || 0,
                payment_method: (method || null) as never,
                notes: notes || null,
                items: lines.map((l) => ({ product_id: l.productId, quantity: Number(l.quantity), unit_price: Number(l.price) })),
              });
            }}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Cliente" htmlFor="customer">
                <NativeSelect id="customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">Consumidor final</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label="Fecha" htmlFor="sale_date" error={fieldErrors.sale_date}>
                <Input id="sale_date" type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} required />
              </FormField>
              <FormField label="Medio de pago" htmlFor="method">
                <NativeSelect id="method" value={method} onChange={(e) => setMethod(e.target.value)}>
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </div>

            <div className="rounded-xl border border-border">
              <div className="hidden grid-cols-[1fr_100px_130px_110px_36px] gap-2 border-b border-border px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:grid">
                <span>Producto</span>
                <span>Cantidad</span>
                <span>Precio unit.</span>
                <span className="text-right">Subtotal</span>
                <span />
              </div>
              <ul className="divide-y divide-border">
                {lines.map((l) => {
                  const p = byId.get(l.productId);
                  const over = p && Number(l.quantity) > p.stock;
                  return (
                    <li key={l.key} className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-[1fr_100px_130px_110px_36px] sm:items-center">
                      <div className="col-span-2 sm:col-span-1">
                        <NativeSelect
                          aria-label="Producto"
                          value={l.productId}
                          onChange={(e) => {
                            const np = byId.get(e.target.value);
                            update(l.key, { productId: e.target.value, price: np ? String(np.sale_price) : l.price });
                          }}
                        >
                          {products.map((x) => (
                            <option key={x.id} value={x.id} disabled={x.stock <= 0}>
                              {x.name} {x.sku ? `(${x.sku})` : ""} — {x.stock <= 0 ? "sin stock" : `${formatNumber(x.stock)} disp.`}
                            </option>
                          ))}
                        </NativeSelect>
                        {over ? <p className="mt-1 text-xs text-destructive">Supera el stock disponible ({formatNumber(p.stock)}).</p> : null}
                      </div>
                      <Input aria-label="Cantidad" type="number" step="any" min="0" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} aria-invalid={Boolean(over)} />
                      <Input aria-label="Precio unitario" type="number" step="0.01" min="0" value={l.price} onChange={(e) => update(l.key, { price: e.target.value })} />
                      <span className="text-right text-sm font-medium tabular">{money((Number(l.quantity) || 0) * (Number(l.price) || 0))}</span>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Quitar" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        <Trash2 />
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <div className="border-t border-border p-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => addLine()}>
                  <Plus /> Agregar producto
                </Button>
              </div>
            </div>
            {fieldErrors.items ? <p className="text-xs text-destructive">{fieldErrors.items[0]}</p> : null}

            <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
              <FormField label="Notas" htmlFor="notes">
                <Input id="notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
              </FormField>
              <div className="grid gap-2 rounded-xl border border-border bg-background/40 p-3 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="tabular">{money(subtotal)}</span>
                </div>
                <label className="flex items-center justify-between gap-2 text-muted-foreground">
                  <span>Descuento</span>
                  <Input type="number" step="0.01" min="0" value={discount} onChange={(e) => setDiscount(e.target.value)} className="h-8 w-28 text-right" aria-label="Descuento" />
                </label>
                <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
                  <span>Total</span>
                  <span className="tabular">{money(total)}</span>
                </div>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending || lines.length === 0 || problems.length > 0}>
                {pending ? <Loader2 className="animate-spin" /> : null}
                Confirmar venta · {money(total)}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
