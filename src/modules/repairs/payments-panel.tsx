"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Ban, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { ReasonDialog } from "@/components/shared/reason-dialog";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatDateTime, formatMoney } from "@/lib/format";
import { registerPaymentAction, voidPaymentAction } from "./actions";

export interface PaymentRow {
  id: string;
  amount: number;
  paid_at: string;
  method: string;
  reference: string | null;
  voided_at: string | null;
  void_reason: string | null;
}

export function PaymentsPanel({
  orderId,
  payments,
  total,
  paid,
  methods,
  canRegister,
  canVoid,
  timeZone,
}: {
  orderId: string;
  payments: PaymentRow[];
  total: number | null;
  paid: number;
  methods: { id: string; name: string; kind: string }[];
  canRegister: boolean;
  canVoid: boolean;
  timeZone: string;
}) {
  const router = useRouter();
  const balance = total === null ? null : Math.max(0, Math.round((total - paid) * 100) / 100);
  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div className="rounded-lg bg-muted/40 p-3">
          <dt className="text-xs text-muted-foreground">Total</dt>
          <dd className="font-semibold tabular">{total === null ? "—" : formatMoney(total)}</dd>
        </div>
        <div className="rounded-lg bg-muted/40 p-3">
          <dt className="text-xs text-muted-foreground">Pagado</dt>
          <dd className="font-semibold tabular">{formatMoney(paid)}</dd>
        </div>
        <div className="rounded-lg bg-muted/40 p-3">
          <dt className="text-xs text-muted-foreground">Saldo</dt>
          <dd className={`font-semibold tabular ${balance ? "text-warning" : ""}`}>{balance === null ? "—" : formatMoney(balance)}</dd>
        </div>
      </dl>
      {payments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin pagos registrados.</p>
      ) : (
        <ul className="divide-y divide-border text-sm">
          {payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 py-2">
              <div className={p.voided_at ? "text-muted-foreground line-through" : ""}>
                <span className="font-medium tabular">{formatMoney(p.amount)}</span> · {p.method}
                <span className="block text-xs text-muted-foreground no-underline">
                  {formatDateTime(p.paid_at, timeZone)}
                  {p.reference ? ` · ${p.reference}` : ""}
                </span>
              </div>
              {p.voided_at ? (
                <Badge variant="destructive" title={p.void_reason ?? undefined}>
                  Anulado
                </Badge>
              ) : canVoid ? (
                <ReasonDialog
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label="Anular pago">
                      <Ban />
                    </Button>
                  }
                  title="Anular pago"
                  description={`Se anula el pago de ${formatMoney(p.amount)} y vuelve a sumar al saldo. No se borra: queda en el historial y la auditoría.`}
                  confirmLabel="Anular pago"
                  action={voidPaymentAction.bind(null, orderId, p.id)}
                  onDone={() => router.refresh()}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canRegister && (balance === null || balance > 0) ? <RegisterPaymentDialog orderId={orderId} balance={balance} methods={methods} /> : null}
      {canRegister && total === null ? <p className="text-xs text-muted-foreground">Sin presupuesto ni importe final: se puede registrar una seña.</p> : null}
    </div>
  );
}

function RegisterPaymentDialog({ orderId, balance, methods }: { orderId: string; balance: number | null; methods: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Una clave por intento: si el envío se repite (doble clic, reintento de red), la base no duplica el pago.
  const [key, setKey] = useState("");
  const { run, pending, fieldErrors } = useServerAction(registerPaymentAction.bind(null, orderId));
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setKey(crypto.randomUUID());
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" className="w-fit">
          <Plus /> Registrar pago
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar pago</DialogTitle>
          <DialogDescription>Admite pagos parciales. Nunca puede superar el saldo. Los pagos en efectivo se asocian a la caja abierta.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <input type="hidden" name="idempotency_key" value={key} />
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Importe" htmlFor="amount" error={fieldErrors.amount}>
              <Input id="amount" name="amount" inputMode="decimal" defaultValue={balance ? String(balance).replace(".", ",") : ""} autoFocus />
            </FormField>
            <FormField label="Medio de pago" htmlFor="method_id" error={fieldErrors.method_id}>
              <NativeSelect id="method_id" name="method_id" defaultValue={methods[0]?.id}>
                {methods.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <FormField label="Referencia (opcional)" htmlFor="reference" error={fieldErrors.reference} hint="N.º de operación o comprobante. Nunca datos de tarjeta.">
            <Input id="reference" name="reference" maxLength={80} autoComplete="off" />
          </FormField>
          <FormField label="Nota (opcional)" htmlFor="notes" error={fieldErrors.notes}>
            <Input id="notes" name="notes" maxLength={500} />
          </FormField>
          <SubmitButton pending={pending}>Registrar pago</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
