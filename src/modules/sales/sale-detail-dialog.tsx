"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Ban, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useServerAction } from "@/hooks/use-server-action";
import { formatDate, formatMoney, formatNumber, PAYMENT_METHOD_LABELS } from "@/lib/format";
import { voidSaleAction } from "@/modules/sales/actions";

export interface SaleDetail {
  id: string;
  number: number;
  sale_date: string;
  status: "completed" | "voided";
  subtotal: number;
  discount: number;
  total: number;
  cost_total: number;
  payment_method: string | null;
  notes: string | null;
  customer: { id: string; name: string } | null;
  items: { description: string; quantity: number; unit_price: number; line_total: number }[];
}

export function SaleDetailDialog({ sale, currency, canVoid }: { sale: SaleDetail; currency: string; canVoid: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const money = (n: number) => formatMoney(n, currency);
  const close = () => router.replace(pathname, { scroll: false });
  const { run, pending } = useServerAction(voidSaleAction, { onSuccess: () => setConfirming(false) });
  const margin = sale.total > 0 ? (sale.total - sale.cost_total) / sale.total : null;

  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            Venta #{sale.number}
            {sale.status === "voided" ? <Badge variant="destructive">Anulada</Badge> : <Badge variant="success">Completada</Badge>}
          </DialogTitle>
          <DialogDescription>
            {formatDate(sale.sale_date, "long")} · {sale.customer?.name ?? "Consumidor final"}
            {sale.payment_method ? ` · ${PAYMENT_METHOD_LABELS[sale.payment_method]}` : ""}
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-border rounded-lg border border-border text-sm">
          {sale.items.map((i, idx) => (
            <li key={idx} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0 truncate">
                {formatNumber(i.quantity)} × {i.description}
                <span className="block text-xs text-muted-foreground">{money(i.unit_price)} c/u</span>
              </span>
              <span className="shrink-0 font-medium tabular">{money(i.line_total)}</span>
            </li>
          ))}
        </ul>
        <div className="grid gap-1 text-sm">
          <Row label="Subtotal" value={money(sale.subtotal)} />
          {sale.discount > 0 ? <Row label="Descuento" value={`−${money(sale.discount)}`} /> : null}
          <Row label="Total" value={money(sale.total)} strong />
          <Row label="Costo de mercadería" value={money(sale.cost_total)} muted />
          <Row label="Ganancia bruta" value={`${money(sale.total - sale.cost_total)}${margin !== null ? ` (${Math.round(margin * 100)}%)` : ""}`} muted />
        </div>
        {sale.notes ? <p className="whitespace-pre-wrap rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">{sale.notes}</p> : null}
        {canVoid && sale.status === "completed" ? (
          confirming ? (
            <div className="grid gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <p className="text-sm">Se devolverá el stock y se eliminará el ingreso asociado. La venta queda registrada como anulada.</p>
              <Input placeholder="Motivo (opcional)" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} aria-label="Motivo de anulación" />
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirming(false)} disabled={pending}>
                  Cancelar
                </Button>
                <Button variant="destructive" disabled={pending} onClick={() => void run(sale.id, reason)}>
                  {pending ? <Loader2 className="animate-spin" /> : null}
                  Confirmar anulación
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <DialogFooter>
              <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setConfirming(true)}>
                <Ban /> Anular venta
              </Button>
            </DialogFooter>
          )
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between ${strong ? "text-base font-semibold" : ""} ${muted ? "text-muted-foreground" : ""}`}>
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}
