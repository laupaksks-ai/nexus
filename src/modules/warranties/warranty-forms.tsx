"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Ban, CheckCircle2, MessageSquareWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { ReasonDialog } from "@/components/shared/reason-dialog";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { openClaimAction, resolveClaimAction, voidWarrantyAction } from "./actions";

export function OpenClaimDialog({ warrantyId }: { warrantyId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(openClaimAction.bind(null, warrantyId));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <MessageSquareWarning /> Registrar reclamo
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reclamo de garantía</DialogTitle>
          <DialogDescription>Anotá qué informa el cliente. Si hace falta trabajar el equipo, creá después una orden nueva y vinculala al resolver.</DialogDescription>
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
          <FormField label="Descripción" htmlFor="description" error={fieldErrors.description}>
            <Textarea id="description" name="description" rows={4} maxLength={2000} autoFocus />
          </FormField>
          <SubmitButton pending={pending}>Registrar reclamo</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ResolveClaimDialog({ warrantyId, claimId, orders }: { warrantyId: string; claimId: string; orders: { id: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(resolveClaimAction.bind(null, warrantyId, claimId));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <CheckCircle2 /> Cerrar reclamo
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cerrar reclamo</DialogTitle>
          <DialogDescription>Queda registrado con fecha y resolución.</DialogDescription>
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
          <FormField label="Resultado" htmlFor="status" error={fieldErrors.status}>
            <NativeSelect id="status" name="status" defaultValue="resolved">
              <option value="resolved">Resuelto (cubierto por la garantía)</option>
              <option value="rejected">Rechazado (no cubierto)</option>
            </NativeSelect>
          </FormField>
          <FormField label="Resolución" htmlFor="resolution" error={fieldErrors.resolution}>
            <Textarea id="resolution" name="resolution" rows={3} maxLength={2000} />
          </FormField>
          {orders.length ? (
            <FormField label="Orden de trabajo vinculada (opcional)" htmlFor="new_repair_order_id" error={fieldErrors.new_repair_order_id}>
              <NativeSelect id="new_repair_order_id" name="new_repair_order_id" defaultValue="">
                <option value="">Ninguna</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : null}
          <SubmitButton pending={pending}>Cerrar reclamo</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function VoidWarrantyButton({ warrantyId }: { warrantyId: string }) {
  const router = useRouter();
  return (
    <ReasonDialog
      trigger={
        <Button variant="ghost" className="text-destructive hover:text-destructive">
          <Ban /> Anular garantía
        </Button>
      }
      title="Anular garantía"
      description="Por ejemplo, si el equipo fue abierto por terceros o tiene daño por humedad. Queda registrado con el motivo."
      confirmLabel="Anular garantía"
      action={voidWarrantyAction.bind(null, warrantyId)}
      onDone={() => router.refresh()}
    />
  );
}
