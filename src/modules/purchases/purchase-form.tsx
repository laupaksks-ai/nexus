"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, PackagePlus, Search, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { BarcodeScannerButton } from "@/components/shared/barcode-scanner";
import { FormField } from "@/components/shared/form-field";
import { formatMoney, formatPercent, parseAmount } from "@/lib/format";
import { cn } from "@/lib/utils";
import { exactMatch, searchProducts } from "@/modules/sales/cart";
import { createPurchaseAction } from "@/modules/purchases/actions";
import { costChange, purchaseLineTotal, purchaseTotal } from "@/modules/purchases/totals";
import type { PaymentKind, ProductUnit } from "@/types/domain";

export interface PurchaseProduct {
  id: string;
  code: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  unit: ProductUnit;
  cost: number;
  tracksExpiry: boolean;
  supplierId: string | null;
}

interface Line {
  key: string;
  productId: string;
  name: string;
  unit: ProductUnit;
  currentCost: number;
  tracksExpiry: boolean;
  quantity: string;
  cost: string;
  lot: string;
  expires: string;
}

const text = (n: number) => (n ? String(n).replace(".", ",") : "");

export function PurchaseForm({
  suppliers,
  products,
  lastCosts,
  methods,
  sessions,
  defaultSupplier,
  today,
}: {
  suppliers: { id: string; name: string }[];
  products: PurchaseProduct[];
  /** Último costo por proveedor: `${supplierId}:${productId}` → costo. */
  lastCosts: Record<string, number>;
  methods: { id: string; name: string; kind: PaymentKind }[];
  sessions: { id: string; label: string }[];
  defaultSupplier: string | null;
  today: string;
}) {
  const router = useRouter();
  const [uuid] = useState(() => crypto.randomUUID());
  const [supplierId, setSupplierId] = useState(defaultSupplier ?? "");
  const [lines, setLines] = useState<Line[]>([]);
  const [term, setTerm] = useState("");
  const [receive, setReceive] = useState(true);
  const [updateCosts, setUpdateCosts] = useState(true);
  const [invoice, setInvoice] = useState({ number: "", date: today, due: "" });
  const [notes, setNotes] = useState("");
  const [payMode, setPayMode] = useState<"none" | "total" | "partial">("none");
  const [paidText, setPaidText] = useState("");
  const [methodId, setMethodId] = useState(methods.find((m) => m.kind === "cash")?.id ?? methods[0]?.id ?? "");
  const [fromCash, setFromCash] = useState(true);
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const searchRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => (term.trim() ? searchProducts(products, term, 12) : []), [products, term]);
  const parsed = lines.map((l) => ({ quantity: parseAmount(l.quantity) ?? 0, unit_cost: parseAmount(l.cost) ?? -1 }));
  const total = purchaseTotal(parsed.map((p) => ({ quantity: p.quantity, unit_cost: Math.max(p.unit_cost, 0) })));
  const method = methods.find((m) => m.id === methodId);
  const isCash = method?.kind === "cash";
  const paid = payMode === "total" ? total : payMode === "partial" ? parseAmount(paidText) ?? 0 : 0;

  function add(p: PurchaseProduct) {
    setLines((ls) => {
      const existing = ls.find((l) => l.productId === p.id && !l.lot && !l.expires);
      if (existing && !p.tracksExpiry) {
        return ls.map((l) => (l === existing ? { ...l, quantity: text((parseAmount(l.quantity) ?? 0) + 1) } : l));
      }
      const last = supplierId ? lastCosts[`${supplierId}:${p.id}`] : undefined;
      return [
        ...ls,
        {
          key: crypto.randomUUID(),
          productId: p.id,
          name: p.name,
          unit: p.unit,
          currentCost: p.cost,
          tracksExpiry: p.tracksExpiry,
          quantity: "1",
          cost: text(last ?? p.cost),
          lot: "",
          expires: "",
        },
      ];
    });
    setTerm("");
    searchRef.current?.focus();
  }

  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function submit() {
    const errs: Record<string, string> = {};
    if (!supplierId) errs.supplier = "Elegí el proveedor.";
    if (!lines.length) errs.items = "Agregá al menos un producto.";
    lines.forEach((l, i) => {
      if (!(parsed[i].quantity > 0)) errs[`q-${l.key}`] = "Cantidad inválida.";
      if (!(parsed[i].unit_cost >= 0)) errs[`c-${l.key}`] = "Costo inválido.";
      if (receive && l.tracksExpiry && !l.expires) errs[`e-${l.key}`] = "Indicá el vencimiento.";
    });
    if (payMode !== "none") {
      if (!(paid > 0)) errs.paid = "Ingresá el importe pagado.";
      else if (paid > total) errs.paid = "El pago no puede superar el total.";
      if (!methodId) errs.method = "Elegí con qué pagaste.";
      if (isCash && fromCash && !sessionId) errs.session = "No hay una caja abierta: abrila o desmarcá “sale de la caja”.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.error("Revisá los datos de la compra.");
      return;
    }
    setBusy(true);
    const result = await createPurchaseAction({
      client_uuid: uuid,
      supplier_id: supplierId,
      items: lines.map((l, i) => ({
        product_id: l.productId,
        quantity: parsed[i].quantity,
        unit_cost: parsed[i].unit_cost,
        lot_code: l.lot.trim() || null,
        expires_on: l.expires || null,
      })),
      receive,
      update_costs: receive && updateCosts,
      invoice_number: invoice.number.trim() || null,
      invoice_date: invoice.date || null,
      due_date: invoice.due || null,
      notes: notes.trim() || null,
      paid_amount: payMode === "none" ? 0 : paid,
      method_id: payMode === "none" ? null : methodId,
      from_cash: payMode !== "none" && isCash && fromCash,
      session_id: payMode !== "none" && isCash && fromCash ? sessionId : null,
    }).catch(() => ({ ok: false as const, error: "No se pudo conectar con el servidor. Podés reintentar: la compra no se va a duplicar." }));
    if (!result.ok) {
      toast.error(result.error);
      setBusy(false);
      return;
    }
    toast.success(result.message);
    router.push(`/purchases/${result.data.id}`);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Proveedor y comprobante</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField label="Proveedor" htmlFor="supplier" error={errors.supplier} className="sm:col-span-2">
              <NativeSelect id="supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">Elegí un proveedor…</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="N.º de factura o remito" htmlFor="invoice">
              <Input id="invoice" value={invoice.number} maxLength={40} onChange={(e) => setInvoice((v) => ({ ...v, number: e.target.value }))} placeholder="Opcional" />
            </FormField>
            <FormField label="Fecha del comprobante" htmlFor="invoice-date">
              <Input id="invoice-date" type="date" value={invoice.date} onChange={(e) => setInvoice((v) => ({ ...v, date: e.target.value }))} />
            </FormField>
            <FormField label="Vence el pago" htmlFor="due" hint="Opcional: para recordar cuándo pagarle.">
              <Input id="due" type="date" value={invoice.due} onChange={(e) => setInvoice((v) => ({ ...v, due: e.target.value }))} />
            </FormField>
            <FormField label="Notas" htmlFor="notes">
              <Input id="notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Productos</CardTitle>
              <CardDescription>Buscá por nombre, código o escaneá el código de barras. El costo sugerido es el último que te cobró este proveedor.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex gap-2">
              <form
                className="relative flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  const exact = exactMatch(products, term);
                  if (exact) add(exact);
                  else if (results[0]) add(results[0]);
                }}
              >
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input ref={searchRef} value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Buscar producto…" aria-label="Buscar producto" className="pl-9" autoComplete="off" />
              </form>
              <BarcodeScannerButton
                onDetected={(code) => {
                  const p = exactMatch(products, code);
                  if (p) add(p);
                  else toast.error(`No hay un producto con el código ${code}.`);
                }}
              />
            </div>
            {results.length ? (
              <ul className="max-h-64 overflow-y-auto rounded-lg border border-border">
                {results.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => add(p)} className="flex w-full items-center justify-between gap-3 border-b border-border/60 px-3 py-2 text-left text-sm last:border-0 hover:bg-accent">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {p.code}
                          {p.barcode ? ` · ${p.barcode}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground tabular">costo {formatMoney(p.cost)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : term.trim() ? (
              <p className="text-sm text-muted-foreground">
                No hay productos que coincidan.{" "}
                <Link href="/products/new" className="text-primary underline underline-offset-2">
                  Crear producto
                </Link>
              </p>
            ) : null}
            {errors.items ? <p className="text-sm text-destructive">{errors.items}</p> : null}

            {lines.length ? (
              <ul className="grid gap-2">
                {lines.map((l, i) => {
                  const change = parsed[i].unit_cost >= 0 ? costChange(l.currentCost, parsed[i].unit_cost) : null;
                  return (
                    <li key={l.key} className="grid gap-2 rounded-lg border border-border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-medium">{l.name}</p>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={`Quitar ${l.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                          <Trash2 />
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <FormField label={l.unit === "unit" ? "Cantidad" : l.unit === "kg" ? "Kilos" : "Litros"} htmlFor={`q-${l.key}`} error={errors[`q-${l.key}`]}>
                          <Input id={`q-${l.key}`} inputMode="decimal" value={l.quantity} onChange={(e) => update(l.key, { quantity: e.target.value })} />
                        </FormField>
                        <FormField label="Costo unitario" htmlFor={`c-${l.key}`} error={errors[`c-${l.key}`]}>
                          <Input id={`c-${l.key}`} inputMode="decimal" value={l.cost} onChange={(e) => update(l.key, { cost: e.target.value })} />
                        </FormField>
                        <FormField label="Vencimiento" htmlFor={`e-${l.key}`} error={errors[`e-${l.key}`]} hint={l.tracksExpiry ? "Obligatorio para este producto." : undefined}>
                          <Input id={`e-${l.key}`} type="date" value={l.expires} onChange={(e) => update(l.key, { expires: e.target.value })} />
                        </FormField>
                        <FormField label="Lote" htmlFor={`l-${l.key}`}>
                          <Input id={`l-${l.key}`} value={l.lot} maxLength={40} onChange={(e) => update(l.key, { lot: e.target.value })} placeholder="Opcional" />
                        </FormField>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className={cn("text-muted-foreground", change !== null && Math.abs(change) >= 0.01 && (change > 0 ? "text-warning" : "text-success"))}>
                          {change === null ? "Sin costo anterior" : Math.abs(change) < 0.01 ? `Igual al costo actual (${formatMoney(l.currentCost)})` : `${change > 0 ? "Sube" : "Baja"} ${formatPercent(Math.abs(change))} contra el costo actual (${formatMoney(l.currentCost)})`}
                        </span>
                        <span className="font-semibold tabular">{formatMoney(purchaseLineTotal({ quantity: parsed[i].quantity, unit_cost: Math.max(parsed[i].unit_cost, 0) }))}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="grid place-items-center gap-2 rounded-lg border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                <PackagePlus className="size-6" />
                Agregá los productos que recibiste.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid content-start gap-4 lg:sticky lg:top-20">
        <Card>
          <CardHeader>
            <CardTitle>Resumen</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="flex items-end justify-between">
              <span className="text-sm text-muted-foreground">Total de la compra</span>
              <span className="text-2xl font-semibold tabular">{formatMoney(total)}</span>
            </div>

            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" checked={receive} onChange={(e) => setReceive(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                <span className="font-medium">Ya recibí la mercadería</span>
                <span className="block text-xs text-muted-foreground">Suma el stock ahora. Si lo desmarcás, queda como pedido pendiente.</span>
              </span>
            </label>
            {receive ? (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={updateCosts} onChange={(e) => setUpdateCosts(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                <span>
                  <span className="font-medium">Actualizar el costo de los productos</span>
                  <span className="block text-xs text-muted-foreground">Los precios de venta no cambian: revisalos si sube el costo.</span>
                </span>
              </label>
            ) : null}

            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Pago</legend>
              <NativeSelect value={payMode} onChange={(e) => setPayMode(e.target.value as typeof payMode)} aria-label="Pago">
                <option value="none">Todavía no pagué (queda a deber)</option>
                <option value="total">Pagué el total</option>
                <option value="partial">Pagué una parte</option>
              </NativeSelect>
              {payMode !== "none" ? (
                <div className="grid gap-3">
                  {payMode === "partial" ? (
                    <FormField label="Importe pagado" htmlFor="paid" error={errors.paid}>
                      <Input id="paid" inputMode="decimal" value={paidText} onChange={(e) => setPaidText(e.target.value)} placeholder="0,00" />
                    </FormField>
                  ) : errors.paid ? (
                    <p className="text-xs text-destructive">{errors.paid}</p>
                  ) : null}
                  <FormField label="Medio de pago" htmlFor="method" error={errors.method}>
                    <NativeSelect id="method" value={methodId} onChange={(e) => setMethodId(e.target.value)}>
                      {methods.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </FormField>
                  {isCash ? (
                    <label className="flex items-start gap-3 text-sm">
                      <input type="checkbox" checked={fromCash} onChange={(e) => setFromCash(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
                      <span>
                        <span className="font-medium">El efectivo sale de la caja</span>
                        <span className="block text-xs text-muted-foreground">Se descuenta del cajón abierto. Desmarcalo si pagaste con plata de otro lado.</span>
                      </span>
                    </label>
                  ) : null}
                  {isCash && fromCash ? (
                    sessions.length ? (
                      sessions.length > 1 ? (
                        <FormField label="Caja" htmlFor="session" error={errors.session}>
                          <NativeSelect id="session" value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                            {sessions.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                          </NativeSelect>
                        </FormField>
                      ) : null
                    ) : (
                      <p className="flex gap-2 text-xs text-warning">
                        <TriangleAlert className="size-4 shrink-0" />
                        {errors.session ?? "No hay una caja abierta."}
                      </p>
                    )
                  ) : null}
                </div>
              ) : null}
            </fieldset>

            {total > 0 ? (
              <dl className="grid grid-cols-2 gap-1 text-sm">
                <dt className="text-muted-foreground">Pagado</dt>
                <dd className="text-right tabular">{formatMoney(Math.min(paid, total))}</dd>
                <dt className="text-muted-foreground">Queda a deber</dt>
                <dd className="text-right font-medium tabular">{formatMoney(Math.max(total - paid, 0))}</dd>
              </dl>
            ) : null}

            <Button size="lg" onClick={() => void submit()} disabled={busy || !lines.length}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {receive ? "Registrar compra" : "Guardar pedido"}
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
