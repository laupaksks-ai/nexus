"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Minus, PackagePlus, Plus, Receipt, Search, ShoppingCart, SplitSquareHorizontal, Trash2, UserRound, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { BarcodeScannerButton } from "@/components/shared/barcode-scanner";
import { formatMoney, formatNumber, formatQty, parseAmount } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PaymentKind, ProductUnit } from "@/types/domain";
import { createSaleAction, type SaleResult } from "@/modules/sales/actions";
import {
  addToCart,
  cartTotals,
  exactMatch,
  lineTotal,
  parseQuantityPrefix,
  paymentStatus,
  round2,
  round3,
  searchProducts,
  suggestedCash,
  type CartLine,
  type PaymentLine,
} from "@/modules/sales/cart";

export interface PosProduct {
  id: string;
  code: string;
  barcode: string | null;
  name: string;
  brand: string | null;
  unit: ProductUnit;
  price: number;
  stock: number;
  category: string | null;
}

export interface PosCustomer {
  id: string;
  name: string;
  balance: number;
  creditLimit: number | null;
  document: string | null;
}

interface Method {
  id: string;
  name: string;
  kind: PaymentKind;
}

interface Draft {
  uuid: string;
  lines: CartLine[];
  discount: number;
  customerId: string | null;
}

const newDraft = (): Draft => ({ uuid: crypto.randomUUID(), lines: [], discount: 0, customerId: null });
function restoreDraft(storageKey: string, products: PosProduct[]): Draft {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return newDraft();
    const d = JSON.parse(raw) as Draft;
    if (!d || !Array.isArray(d.lines) || typeof d.uuid !== "string") return newDraft();
    // Precios y nombres actualizados; se quitan productos dados de baja.
    const current = new Map(products.map((p) => [p.id, p]));
    const lines = d.lines.flatMap((l) => {
      if (!l.productId) return [l];
      const p = current.get(l.productId);
      return p ? [{ ...l, name: p.name, price: p.price, stock: p.stock, discount: Math.min(l.discount, round2(p.price * l.quantity)) }] : [];
    });
    return { ...d, lines };
  } catch {
    return newDraft();
  }
}

const amountText = (n: number) => (n ? String(n).replace(".", ",") : "");

export function PointOfSale({
  orgId,
  products,
  methods,
  customers,
  sessions,
  canDiscount,
  allowNegativeStock,
}: {
  orgId: string;
  products: PosProduct[];
  methods: Method[];
  customers: PosCustomer[];
  sessions: { id: string; label: string }[];
  canDiscount: boolean;
  allowNegativeStock: boolean;
}) {
  const router = useRouter();
  const storageKey = `kn:pos:${orgId}`;
  const searchRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<Draft>(() => restoreDraft(storageKey, products));
  const [term, setTerm] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? null);
  const [checkout, setCheckout] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [done, setDone] = useState<SaleResult | null>(null);

  // El carrito sobrevive a una recarga o corte de luz (incluye el identificador
  // de la venta, así un reintento nunca duplica).
  useEffect(() => {
    try {
      if (draft.lines.length) localStorage.setItem(storageKey, JSON.stringify(draft));
      else localStorage.removeItem(storageKey);
    } catch {}
  }, [draft, storageKey]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const { quantity: prefixQty, term: searchTerm } = parseQuantityPrefix(term);
  const results = useMemo(() => (searchTerm.length >= 1 ? searchProducts(products, searchTerm, 40) : []), [products, searchTerm]);
  const totals = cartTotals(draft.lines, draft.discount);
  const focusSearch = () => requestAnimationFrame(() => searchRef.current?.focus());

  const add = useCallback(
    (p: PosProduct, qty = 1) => {
      setDraft((d) => {
        const existing = d.lines.find((l) => l.productId === p.id)?.quantity ?? 0;
        if (!allowNegativeStock && existing + qty > p.stock) {
          toast.warning(p.stock <= 0 ? `${p.name}: sin stock registrado.` : `${p.name}: quedan ${formatQty(p.stock, p.unit)} en stock.`);
        }
        return { ...d, lines: addToCart(d.lines, p, qty) };
      });
      setTerm("");
      setHighlight(0);
      focusSearch();
    },
    [allowNegativeStock],
  );

  const submitSearch = () => {
    const exact = exactMatch(products, searchTerm);
    if (exact) return add(exact, prefixQty);
    const pick = results[highlight] ?? (results.length === 1 ? results[0] : null);
    if (pick) return add(pick, prefixQty);
    if (searchTerm) toast.error(`No se encontró “${searchTerm}”.`);
  };

  const onScan = (code: string) => {
    const p = exactMatch(products, code);
    if (p) add(p, 1);
    else toast.error(`El código ${code} no está cargado en productos.`);
  };

  const updateLine = (key: string, patch: Partial<CartLine>) =>
    setDraft((d) => ({
      ...d,
      lines: d.lines.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        // El descuento de una línea nunca supera su importe.
        return { ...next, discount: Math.min(next.discount, round2(next.price * next.quantity)) };
      }),
    }));
  const removeLine = (key: string) => setDraft((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== key) }));
  const clear = () => {
    setDraft(newDraft());
    setTerm("");
    focusSearch();
  };

  // Atajos: F2 buscar · F4 cobrar · Esc limpiar búsqueda
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "F4" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        if (draft.lines.length && !checkout && !done) setCheckout(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [draft.lines.length, checkout, done]);

  const customer = customers.find((c) => c.id === draft.customerId) ?? null;

  return (
    <div className="grid gap-4 lg:h-[calc(100dvh-7.5rem)] lg:grid-cols-[minmax(0,1fr)_400px]">
      {/* Búsqueda y resultados */}
      <section className="flex min-h-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="relative min-w-0 flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              submitSearch();
            }}
          >
            <Search className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={term}
              onChange={(e) => {
                setTerm(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlight((h) => Math.min(h + 1, Math.max(results.length - 1, 0)));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlight((h) => Math.max(h - 1, 0));
                } else if (e.key === "Escape") setTerm("");
              }}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              placeholder="Escaneá o buscá por nombre / código (3*código suma 3)"
              aria-label="Buscar producto o escanear código"
              className="h-12 pl-10 text-base"
            />
          </form>
          <BarcodeScannerButton onDetected={onScan} />
          <Button type="button" variant="outline" onClick={() => setManualOpen(true)} className="h-12">
            <PackagePlus /> <span className="hidden sm:inline">Varios</span>
          </Button>
        </div>
        {sessions.length > 1 ? (
          <NativeSelect value={sessionId ?? ""} onChange={(e) => setSessionId(e.target.value)} aria-label="Caja" className="w-fit">
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </NativeSelect>
        ) : null}

        <div className="min-h-40 flex-1 overflow-y-auto rounded-xl border border-border scrollbar-thin">
          {searchTerm ? (
            results.length ? (
              <ul role="listbox" aria-label="Resultados">
                {results.map((p, i) => (
                  <li key={p.id} role="option" aria-selected={i === highlight}>
                    <button
                      type="button"
                      onClick={() => add(p, prefixQty)}
                      onMouseEnter={() => setHighlight(i)}
                      className={cn("flex w-full items-center gap-3 border-b border-border/60 px-4 py-3 text-left", i === highlight && "bg-primary/10")}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {p.code}
                          {p.barcode ? ` · ${p.barcode}` : ""}
                          {p.category ? ` · ${p.category}` : ""}
                        </span>
                      </span>
                      <Badge variant={p.stock <= 0 ? "destructive" : "secondary"} className="tabular">
                        {p.stock <= 0 ? "Sin stock" : formatQty(p.stock, p.unit)}
                      </Badge>
                      <span className="w-24 text-right font-semibold tabular">{formatMoney(p.price)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-6 text-center text-sm text-muted-foreground">Sin resultados para “{searchTerm}”.</p>
            )
          ) : (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground">
              <div className="grid gap-2">
                <ShoppingCart className="mx-auto size-8 opacity-40" />
                <p>Escaneá un código con el lector o empezá a escribir.</p>
                <p className="text-xs">
                  <kbd className="rounded border border-border px-1">F2</kbd> buscar · <kbd className="rounded border border-border px-1">↑ ↓</kbd> elegir ·{" "}
                  <kbd className="rounded border border-border px-1">Enter</kbd> agregar · <kbd className="rounded border border-border px-1">F4</kbd> cobrar
                </p>
                <p className="text-xs">{formatNumber(products.length, 0)} productos activos disponibles.</p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Carrito */}
      <section className="flex min-h-0 flex-col rounded-xl border border-border bg-card">
        <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="font-semibold">
            Venta actual <span className="text-sm font-normal text-muted-foreground">· {formatNumber(totals.items, 3)} ítems</span>
          </h2>
          {draft.lines.length ? (
            <Button variant="ghost" size="sm" onClick={clear}>
              <X /> Vaciar
            </Button>
          ) : null}
        </header>
        <ul className="min-h-32 flex-1 divide-y divide-border overflow-y-auto scrollbar-thin">
          {draft.lines.length === 0 ? <li className="p-6 text-center text-sm text-muted-foreground">El carrito está vacío.</li> : null}
          {draft.lines.map((l) => {
            const stock = l.productId ? byId.get(l.productId)?.stock ?? l.stock : null;
            const short = stock !== null && l.quantity > stock;
            const step = l.unit === "unit" ? 1 : 0.1;
            return (
              <li key={l.key} className="grid gap-2 px-4 py-3">
                <div className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 text-sm font-medium leading-tight">{l.name}</span>
                  <span className="font-semibold tabular">{formatMoney(lineTotal(l))}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center rounded-lg border border-border">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Restar"
                      onClick={() => (l.quantity - step <= 0 ? removeLine(l.key) : updateLine(l.key, { quantity: round3(l.quantity - step) }))}
                    >
                      <Minus />
                    </Button>
                    <input
                      aria-label={`Cantidad de ${l.name}`}
                      inputMode="decimal"
                      className="w-14 bg-transparent text-center text-sm tabular outline-none"
                      value={formatNumber(l.quantity, 3)}
                      onChange={(e) => {
                        const q = parseAmount(e.target.value);
                        if (q !== null && q > 0) updateLine(l.key, { quantity: l.unit === "unit" ? Math.round(q) || 1 : round3(q) });
                      }}
                    />
                    <Button variant="ghost" size="icon-sm" aria-label="Sumar" onClick={() => updateLine(l.key, { quantity: round3(l.quantity + step) })}>
                      <Plus />
                    </Button>
                  </div>
                  <span className="text-xs text-muted-foreground tabular">× {formatMoney(l.price)}</span>
                  {canDiscount ? (
                    <input
                      aria-label={`Descuento de ${l.name}`}
                      inputMode="decimal"
                      placeholder="Desc. $"
                      className="ml-auto w-20 rounded-md border border-border bg-transparent px-2 py-1 text-right text-xs tabular outline-none focus:border-ring"
                      defaultValue={l.discount ? amountText(l.discount) : ""}
                      onBlur={(e) => {
                        const v = parseAmount(e.target.value) ?? 0;
                        const max = round2(l.price * l.quantity);
                        updateLine(l.key, { discount: Math.min(Math.max(round2(v), 0), max) });
                      }}
                    />
                  ) : (
                    <span className="ml-auto" />
                  )}
                  <Button variant="ghost" size="icon-sm" aria-label={`Quitar ${l.name}`} onClick={() => removeLine(l.key)}>
                    <Trash2 className="text-muted-foreground" />
                  </Button>
                </div>
                {short ? <p className="text-xs text-warning">Stock registrado: {formatQty(Math.max(stock ?? 0, 0), l.unit)}</p> : null}
              </li>
            );
          })}
        </ul>
        <footer className="grid gap-2 border-t border-border p-4">
          {totals.lineDiscounts > 0 || totals.discount > 0 ? (
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Subtotal</span>
              <span className="tabular">{formatMoney(totals.gross)}</span>
            </div>
          ) : null}
          {totals.lineDiscounts > 0 ? (
            <div className="flex justify-between text-sm text-muted-foreground">
              <span>Descuentos por producto</span>
              <span className="tabular">−{formatMoney(totals.lineDiscounts)}</span>
            </div>
          ) : null}
          {canDiscount && draft.lines.length ? (
            <label className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
              <span>Descuento general</span>
              <input
                key={draft.uuid}
                inputMode="decimal"
                placeholder="$ 0"
                className="w-28 rounded-md border border-border bg-transparent px-2 py-1 text-right tabular outline-none focus:border-ring"
                defaultValue={draft.discount ? amountText(draft.discount) : ""}
                onBlur={(e) => setDraft((d) => ({ ...d, discount: Math.max(parseAmount(e.target.value) ?? 0, 0) }))}
              />
            </label>
          ) : null}
          {customers.length ? (
            <label className="flex items-center gap-2 text-sm">
              <UserRound className="size-4 text-muted-foreground" />
              <NativeSelect value={draft.customerId ?? ""} onChange={(e) => setDraft((d) => ({ ...d, customerId: e.target.value || null }))} aria-label="Cliente" className="h-8">
                <option value="">Consumidor final</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.balance > 0 ? ` (debe ${formatMoney(c.balance)})` : ""}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : null}
          <div className="flex items-end justify-between pt-1">
            <span className="text-sm font-medium">Total</span>
            <span className="text-3xl font-semibold tracking-tight tabular">{formatMoney(totals.total)}</span>
          </div>
          <Button size="lg" className="h-14 text-lg" disabled={!draft.lines.length || totals.total <= 0} onClick={() => setCheckout(true)}>
            <Receipt /> Cobrar <kbd className="ml-1 hidden rounded border border-primary-foreground/30 px-1 text-xs sm:inline">F4</kbd>
          </Button>
        </footer>
      </section>

      {checkout ? (
        <CheckoutDialog
          total={totals.total}
          methods={methods}
          customer={customer}
          onCancel={() => {
            setCheckout(false);
            focusSearch();
          }}
          onConfirm={async (payments, notes) => {
            const result = await createSaleAction(
              {
                client_uuid: draft.uuid,
                items: draft.lines.map((l) =>
                  l.productId
                    ? { product_id: l.productId, quantity: l.quantity, discount: l.discount }
                    : { product_id: null, description: l.name, unit_price: l.price, quantity: l.quantity, discount: l.discount },
                ),
                payments: payments.map((p) => ({ method_id: p.methodId, amount: p.amount })),
                discount: totals.discount,
                customer_id: draft.customerId,
                notes: notes || null,
              },
              sessionId,
            ).catch(() => ({ ok: false as const, error: "No se pudo conectar con el servidor. La venta NO se registró; podés reintentar sin riesgo de duplicarla." }));
            if (!result.ok) {
              toast.error(result.error);
              return false;
            }
            setCheckout(false);
            setDone(result.data);
            setDraft(newDraft());
            router.refresh();
            return true;
          }}
        />
      ) : null}

      {manualOpen ? (
        <ManualItemDialog
          onClose={() => {
            setManualOpen(false);
            focusSearch();
          }}
          onAdd={(name, price, qty) => {
            setDraft((d) => ({
              ...d,
              lines: [{ key: `manual-${Date.now()}`, productId: null, name, unit: "unit", price, quantity: qty, discount: 0, stock: null }, ...d.lines],
            }));
            setManualOpen(false);
            focusSearch();
          }}
        />
      ) : null}

      {done ? (
        <Dialog
          open
          onOpenChange={(o) => {
            if (!o) {
              setDone(null);
              focusSearch();
            }
          }}
        >
          <DialogContent className="sm:max-w-sm">
            <DialogHeader className="items-center text-center">
              <CheckCircle2 className="size-12 text-success" />
              <DialogTitle>Venta #{done.number} registrada</DialogTitle>
              <DialogDescription>Total {formatMoney(done.total)}</DialogDescription>
            </DialogHeader>
            {done.change > 0 ? (
              <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 text-center">
                <p className="text-xs uppercase tracking-wide text-muted-foreground">Vuelto</p>
                <p className="text-4xl font-semibold tabular text-primary">{formatMoney(done.change)}</p>
              </div>
            ) : null}
            <DialogFooter className="gap-2 sm:justify-center">
              <Button asChild variant="outline">
                <Link href={`/sales/${done.id}`}>
                  <Receipt /> Comprobante
                </Link>
              </Button>
              <Button
                autoFocus
                onClick={() => {
                  setDone(null);
                  focusSearch();
                }}
              >
                Nueva venta
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

// --- Cobro ------------------------------------------------------------------------------
function CheckoutDialog({
  total,
  methods,
  customer,
  onCancel,
  onConfirm,
}: {
  total: number;
  methods: Method[];
  customer: PosCustomer | null;
  onCancel: () => void;
  onConfirm: (payments: PaymentLine[], notes: string) => Promise<boolean>;
}) {
  const cash = methods.find((m) => m.kind === "cash") ?? methods[0];
  const [split, setSplit] = useState(false);
  const [single, setSingle] = useState<string>(cash?.id ?? "");
  const [received, setReceived] = useState("");
  const [rows, setRows] = useState<{ methodId: string; amount: string }[]>([{ methodId: cash?.id ?? "", amount: "" }]);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const kindOf = (id: string) => methods.find((m) => m.id === id)?.kind ?? "other";
  const singleKind = kindOf(single);
  const payments: PaymentLine[] = split
    ? rows.filter((r) => r.methodId).map((r) => ({ methodId: r.methodId, kind: kindOf(r.methodId), amount: parseAmount(r.amount) ?? 0 }))
    : [{ methodId: single, kind: singleKind, amount: singleKind === "cash" ? parseAmount(received) ?? total : total }];
  const status = paymentStatus(total, payments);
  const usesAccount = payments.some((p) => p.kind === "account" && p.amount > 0);
  const accountAmount = payments.filter((p) => p.kind === "account").reduce((s, p) => s + p.amount, 0);
  const overLimit = Boolean(customer && customer.creditLimit !== null && usesAccount && customer.balance + accountAmount > customer.creditLimit);
  const blocked = !status.ok || (usesAccount && !customer) || busy;

  const confirm = async () => {
    if (blocked) return;
    setBusy(true);
    const ok = await onConfirm(payments, notes.trim());
    if (!ok) setBusy(false);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Cobrar {formatMoney(total)}</DialogTitle>
          <DialogDescription>Elegí el medio de pago. Para pagos combinados usá “Dividir pago”.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          {!split ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {methods.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSingle(m.id)}
                    aria-pressed={single === m.id}
                    className={cn(
                      "rounded-lg border px-3 py-3 text-sm font-medium transition-colors",
                      single === m.id ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-accent",
                    )}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
              {singleKind === "cash" ? (
                <div className="grid gap-2">
                  <label htmlFor="received" className="text-sm font-medium">
                    Paga con
                  </label>
                  <Input id="received" inputMode="decimal" autoFocus value={received} onChange={(e) => setReceived(e.target.value)} placeholder={amountText(total)} className="h-12 text-xl tabular" />
                  <div className="flex flex-wrap gap-2">
                    {suggestedCash(total).map((v) => (
                      <Button key={v} type="button" variant="secondary" size="sm" onClick={() => setReceived(amountText(v))}>
                        {v === total ? "Exacto" : formatMoney(v, { compact: true })}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="grid gap-2">
              {rows.map((r, i) => (
                <div key={i} className="flex gap-2">
                  <NativeSelect
                    aria-label="Medio de pago"
                    value={r.methodId}
                    onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, methodId: e.target.value } : x)))}
                    className="min-w-36"
                  >
                    {methods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </NativeSelect>
                  <Input
                    aria-label="Importe"
                    inputMode="decimal"
                    value={r.amount}
                    onChange={(e) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    placeholder="0,00"
                    className="tabular"
                  />
                  {rows.length > 1 ? (
                    <Button type="button" variant="ghost" size="icon" aria-label="Quitar" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                      <X />
                    </Button>
                  ) : null}
                </div>
              ))}
              {rows.length < 6 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  onClick={() => setRows((rs) => [...rs, { methodId: methods.find((m) => !rs.some((x) => x.methodId === m.id))?.id ?? methods[0].id, amount: amountText(status.missing) }])}
                >
                  <Plus /> Agregar medio
                </Button>
              ) : null}
            </div>
          )}

          <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setSplit((s) => !s)}>
            <SplitSquareHorizontal /> {split ? "Un solo medio de pago" : "Dividir pago"}
          </Button>

          <dl className="grid grid-cols-3 gap-2 rounded-xl border border-border p-3 text-center">
            <div>
              <dt className="text-xs text-muted-foreground">Total</dt>
              <dd className="font-semibold tabular">{formatMoney(total)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{status.missing > 0 ? "Falta" : "Pagado"}</dt>
              <dd className={cn("font-semibold tabular", status.missing > 0 && "text-destructive")}>{formatMoney(status.missing > 0 ? status.missing : status.paid)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Vuelto</dt>
              <dd className="text-lg font-semibold tabular text-primary">{formatMoney(status.change)}</dd>
            </div>
          </dl>

          {status.nonCashExceeds ? <p className="text-sm text-destructive">Solo el efectivo admite vuelto: los otros medios no pueden superar el total.</p> : null}
          {usesAccount && !customer ? <p className="text-sm text-destructive">Para vender fiado, elegí el cliente en el carrito.</p> : null}
          {usesAccount && customer ? (
            <p className={cn("text-sm", overLimit ? "text-destructive" : "text-muted-foreground")}>
              {customer.name} queda debiendo {formatMoney(customer.balance + accountAmount)}
              {customer.creditLimit !== null ? ` (límite ${formatMoney(customer.creditLimit)})` : ""}.
            </p>
          ) : null}

          <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Nota de la venta (opcional)" aria-label="Nota" />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
              Volver
            </Button>
            <Button type="submit" size="lg" disabled={blocked}>
              {busy ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
              Confirmar venta
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Ítem sin código ("Varios") --------------------------------------------------------------
function ManualItemDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, price: number, qty: number) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  const p = parseAmount(price);
  const q = parseAmount(qty);
  const valid = p !== null && p > 0 && q !== null && q > 0 && Number.isInteger(q);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Ítem sin código</DialogTitle>
          <DialogDescription>Para algo que no está cargado. No descuenta stock y se registra sin costo.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onAdd(name.trim() || "Varios", round2(p!), q!);
          }}
        >
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Descripción (ej.: Varios)" aria-label="Descripción" autoFocus />
          <div className="grid grid-cols-2 gap-2">
            <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="Precio" aria-label="Precio" />
            <Input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" placeholder="Cantidad" aria-label="Cantidad" />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!valid}>
              <Plus /> Agregar
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
