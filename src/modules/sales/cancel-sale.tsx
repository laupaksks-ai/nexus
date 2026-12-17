"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Ban, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useServerAction } from "@/hooks/use-server-action";
import { cancelSaleAction } from "@/modules/sales/actions";

export function CancelSaleButton({ saleId, number }: { saleId: string; number: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { run, pending, fieldErrors } = useServerAction(cancelSaleAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-destructive print:hidden">
          <Ban /> Anular venta
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>¿Anular la venta #{number}?</DialogTitle>
          <DialogDescription>
            Se repone el stock, se devuelve el efectivo desde la caja abierta, se revierte el ingreso en finanzas y, si fue fiado, la deuda del cliente. La venta queda
            registrada como anulada con tu usuario y el motivo.
          </DialogDescription>
        </DialogHeader>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo de la anulación (obligatorio)" maxLength={300} rows={3} autoFocus />
        {fieldErrors.reason ? <p className="text-xs text-destructive">{fieldErrors.reason[0]}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Volver
          </Button>
          <Button variant="destructive" disabled={pending || reason.trim().length < 5} onClick={() => void run(saleId, reason)}>
            {pending ? <Loader2 className="animate-spin" /> : <Ban />} Anular
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
