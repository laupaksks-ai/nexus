"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Lock, LockOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney } from "@/lib/format";
import { money } from "@/lib/validation/schemas";
import { closeCashAction, openCashAction } from "./actions";

export function OpenCashForm() {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(openCashAction);
  return (
    <form
      noValidate
      className="flex flex-col gap-3 sm:flex-row sm:items-end"
      action={async (fd) => {
        if ((await run(fd)).ok) router.refresh();
      }}
    >
      <FormField label="Efectivo inicial" htmlFor="opening_amount" error={fieldErrors.opening_amount} hint="Lo que hay en la caja al empezar." className="sm:w-64">
        <Input id="opening_amount" name="opening_amount" inputMode="decimal" defaultValue="0" required />
      </FormField>
      <SubmitButton pending={pending}>
        <LockOpen /> Abrir caja
      </SubmitButton>
    </form>
  );
}

export function CloseCashDialog({ registerId, expected }: { registerId: string; expected: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [counted, setCounted] = useState("");
  const { run, pending, fieldErrors } = useServerAction(closeCashAction.bind(null, registerId));
  const parsed = money().safeParse(counted);
  const diff = counted.trim() && parsed.success && parsed.data !== null ? Math.round((parsed.data - expected) * 100) / 100 : null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Lock /> Cerrar caja
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cerrar caja</DialogTitle>
          <DialogDescription>Contá el efectivo y cargá el total. La diferencia con lo esperado queda registrada.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3"
          action={async (fd) => {
            if ((await run(fd)).ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <p className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
            Efectivo esperado: <span className="font-semibold tabular">{formatMoney(expected)}</span>
          </p>
          <FormField label="Efectivo contado" htmlFor="counted_amount" error={fieldErrors.counted_amount}>
            <Input id="counted_amount" name="counted_amount" inputMode="decimal" required value={counted} onChange={(e) => setCounted(e.target.value)} autoFocus />
          </FormField>
          {diff !== null ? (
            <p className={`text-sm ${diff === 0 ? "text-success" : "text-warning"}`} aria-live="polite">
              {diff === 0 ? "Cierra justo." : diff > 0 ? `Sobran ${formatMoney(diff)}.` : `Faltan ${formatMoney(-diff)}.`}
            </p>
          ) : null}
          <FormField label="Notas" htmlFor="notes" error={fieldErrors.notes} hint="Opcional. Explicá la diferencia si la hay.">
            <Textarea id="notes" name="notes" rows={2} maxLength={1000} />
          </FormField>
          <SubmitButton pending={pending}>Cerrar caja</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
