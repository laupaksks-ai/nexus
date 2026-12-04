"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { PAYMENT_METHOD_LABELS } from "@/lib/format";
import { todayISO } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { createTransactionAction, updateTransactionAction } from "@/modules/finance/actions";
import type { Category, Transaction } from "@/types/domain";

export function TransactionFormDialog({
  trigger,
  categories,
  customers,
  transaction,
  autoOpenParam,
}: {
  trigger: ReactNode;
  categories: Category[];
  customers: { id: string; name: string }[];
  transaction?: Transaction;
  autoOpenParam?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const wantOpen = Boolean(autoOpenParam) && params.get("new") === "1";
  const [open, setOpen] = useState(wantOpen);
  // Open when navigated to ?new=1 (adjust state during render, no effect).
  const [prevWantOpen, setPrevWantOpen] = useState(wantOpen);
  if (wantOpen !== prevWantOpen) {
    setPrevWantOpen(wantOpen);
    if (wantOpen) setOpen(true);
  }
  const [type, setType] = useState<"income" | "expense">(transaction?.type ?? "expense");

  const close = (v: boolean) => {
    setOpen(v);
    if (!v && params.get("new")) router.replace(pathname);
  };

  const action = transaction ? updateTransactionAction.bind(null, transaction.id) : createTransactionAction;
  const { run, pending, fieldErrors } = useServerAction(action, { onSuccess: () => close(false) });
  const available = categories.filter((c) => c.kind === type);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{transaction ? "Editar movimiento" : "Nuevo movimiento"}</DialogTitle>
          <DialogDescription>Registrá un ingreso o un gasto. Las ventas se cargan desde el módulo Ventas.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Tipo de movimiento">
            {(["income", "expense"] as const).map((t) => (
              <label
                key={t}
                className={cn(
                  "cursor-pointer rounded-md py-1.5 text-center text-sm font-medium text-muted-foreground transition-all",
                  type === t && (t === "income" ? "bg-success/15 text-success shadow-sm" : "bg-destructive/15 text-destructive shadow-sm"),
                )}
              >
                <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
                {t === "income" ? "Ingreso" : "Gasto"}
              </label>
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Importe" htmlFor="amount" error={fieldErrors.amount}>
              <Input id="amount" name="amount" type="number" step="0.01" min="0.01" inputMode="decimal" required defaultValue={transaction?.amount} autoFocus />
            </FormField>
            <FormField label="Fecha" htmlFor="occurred_on" error={fieldErrors.occurred_on}>
              <Input id="occurred_on" name="occurred_on" type="date" required defaultValue={transaction?.occurred_on ?? todayISO()} />
            </FormField>
          </div>
          <FormField label="Categoría" htmlFor="category_id" error={fieldErrors.category_id}>
            <NativeSelect id="category_id" name="category_id" defaultValue={transaction?.category_id ?? ""} key={type}>
              <option value="">Sin categoría</option>
              {available.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Descripción" htmlFor="description" error={fieldErrors.description}>
            <Input id="description" name="description" maxLength={300} defaultValue={transaction?.description ?? ""} placeholder="Ej.: Factura de luz de mayo" />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Medio de pago" htmlFor="payment_method" error={fieldErrors.payment_method}>
              <NativeSelect id="payment_method" name="payment_method" defaultValue={transaction?.payment_method ?? ""}>
                <option value="">—</option>
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Cliente (opcional)" htmlFor="customer_id" error={fieldErrors.customer_id}>
              <NativeSelect id="customer_id" name="customer_id" defaultValue={transaction?.customer_id ?? ""}>
                <option value="">—</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>{transaction ? "Guardar cambios" : "Registrar"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
