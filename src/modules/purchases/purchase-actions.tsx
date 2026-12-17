"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Ban, HandCoins, PackageCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney } from "@/lib/format";
import { cancelPurchaseAction, paySupplierAction, receivePurchaseAction } from "@/modules/purchases/actions";
import type { PaymentKind } from "@/types/domain";

export function PaySupplierDialog({
  purchaseId,
  balance,
  methods,
  sessions,
}: {
  purchaseId: string;
  balance: number;
  methods: { id: string; name: string; kind: PaymentKind }[];
  sessions: { id: string; label: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [methodId, setMethodId] = useState(methods.find((m) => m.kind === "cash")?.id ?? methods[0]?.id ?? "");
  const [fromCash, setFromCash] = useState(true);
  const pay = useServerAction(paySupplierAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const isCash = methods.find((m) => m.id === methodId)?.kind === "cash";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <HandCoins /> Registrar pago
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Pago al proveedor</DialogTitle>
          <DialogDescription>Queda a deber {formatMoney(balance)}. El pago se registra como egreso en finanzas.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void pay.run(fd)} className="grid gap-4" noValidate>
          <input type="hidden" name="purchase_id" value={purchaseId} />
          <FormField label="Importe" htmlFor="pay-amount" error={pay.fieldErrors.amount}>
            <Input id="pay-amount" name="amount" inputMode="decimal" defaultValue={String(balance).replace(".", ",")} autoFocus />
          </FormField>
          <FormField label="Medio de pago" htmlFor="pay-method" error={pay.fieldErrors.method_id}>
            <NativeSelect id="pay-method" name="method_id" value={methodId} onChange={(e) => setMethodId(e.target.value)}>
              {methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {isCash ? (
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="from_cash" checked={fromCash} onChange={(e) => setFromCash(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                <span className="font-medium">El efectivo sale de la caja</span>
                <span className="block text-xs text-muted-foreground">{sessions.length ? "Se descuenta del cajón abierto." : "No hay una caja abierta: desmarcalo o abrí la caja."}</span>
              </span>
            </label>
          ) : null}
          {isCash && fromCash && sessions.length > 1 ? (
            <FormField label="Caja" htmlFor="pay-session">
              <NativeSelect id="pay-session" name="session_id">
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : isCash && fromCash && sessions.length === 1 ? (
            <input type="hidden" name="session_id" value={sessions[0].id} />
          ) : null}
          <FormField label="Nota" htmlFor="pay-notes">
            <Input id="pay-notes" name="notes" maxLength={300} placeholder="Opcional (ej.: transferencia n.º …)" />
          </FormField>
          <DialogFooter>
            <SubmitButton pending={pay.pending}>Registrar pago</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ReceivePurchaseDialog({ purchaseId }: { purchaseId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [updateCosts, setUpdateCosts] = useState(true);
  const receive = useServerAction(receivePurchaseAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <PackageCheck /> Recibir mercadería
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>¿Llegó el pedido?</DialogTitle>
          <DialogDescription>Se suma al stock todo lo pedido, con sus lotes y vencimientos.</DialogDescription>
        </DialogHeader>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={updateCosts} onChange={(e) => setUpdateCosts(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
          <span>
            <span className="font-medium">Actualizar el costo de los productos</span>
            <span className="block text-xs text-muted-foreground">Los precios de venta no cambian.</span>
          </span>
        </label>
        <DialogFooter>
          <Button onClick={() => void receive.run(purchaseId, updateCosts)} disabled={receive.pending}>
            Confirmar recepción
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelPurchaseDialog({ purchaseId }: { purchaseId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const cancel = useServerAction(cancelPurchaseAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Ban /> Cancelar pedido
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Cancelar el pedido</DialogTitle>
          <DialogDescription>Solo se pueden cancelar pedidos que no se recibieron ni se pagaron. Queda registrado con el motivo.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void cancel.run(fd)} className="grid gap-4" noValidate>
          <input type="hidden" name="purchase_id" value={purchaseId} />
          <FormField label="Motivo" htmlFor="cancel-reason" error={cancel.fieldErrors.reason}>
            <Input id="cancel-reason" name="reason" maxLength={300} placeholder="Ej.: el proveedor no tenía stock" autoFocus />
          </FormField>
          <DialogFooter>
            <SubmitButton pending={cancel.pending} variant="destructive">
              Cancelar pedido
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
