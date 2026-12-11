"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Archive, ArchiveRestore, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { archiveAnimalAction, deleteAnimalAction, restoreAnimalAction } from "@/modules/animals/actions";
import { rotateQrAction } from "@/modules/qr/actions";

export function ArchiveAnimalDialog({ animalId, label }: { animalId: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(archiveAnimalAction.bind(null, animalId), {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Archive /> Dar de baja
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Dar de baja a {label}</DialogTitle>
          <DialogDescription>
            El animal deja de aparecer en los listados activos, pero su ficha e historial completo se conservan y pueden consultarse en “Bajas”. Se puede reactivar.
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
          <FormField label="Motivo de la baja" htmlFor="arch-status" error={fieldErrors.status}>
            <NativeSelect id="arch-status" name="status" defaultValue="transferred">
              <option value="transferred">Venta, transferencia o egreso</option>
              <option value="deceased">Fallecimiento</option>
            </NativeSelect>
          </FormField>
          <FormField label="Detalle *" htmlFor="arch-reason" error={fieldErrors.reason}>
            <Textarea id="arch-reason" name="reason" required minLength={3} maxLength={300} rows={3} />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending} variant="destructive">
              Confirmar baja
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RestoreAnimalButton({ animalId }: { animalId: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="outline" size="sm">
          <ArchiveRestore /> Reactivar
        </Button>
      }
      title="Reactivar animal"
      description="Vuelve a los listados activos con estado “En observación” hasta que se revise su situación."
      confirmLabel="Reactivar"
      destructive={false}
      action={() => restoreAnimalAction(animalId)}
      onDone={() => router.refresh()}
    />
  );
}

export function DeleteAnimalButton({ animalId, label }: { animalId: string; label: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive">
          <Trash2 /> Eliminar registro
        </Button>
      }
      title={`¿Eliminar definitivamente a ${label}?`}
      description="Solo es posible si el animal no tiene historial sanitario (vacunas, inspecciones, casos u observaciones). Si lo tiene, dalo de baja para conservar la trazabilidad. Esta acción no se puede deshacer."
      confirmLabel="Eliminar"
      action={() => deleteAnimalAction(animalId)}
      onDone={() => {
        router.push("/animals");
        router.refresh();
      }}
    />
  );
}

export function RotateQrButton({ animalId }: { animalId: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm">
          <RefreshCw /> Regenerar QR
        </Button>
      }
      title="Regenerar código QR"
      description="Usalo si una etiqueta se perdió o fue copiada. El código anterior deja de funcionar de inmediato y habrá que imprimir una nueva etiqueta."
      confirmLabel="Regenerar"
      action={() => rotateQrAction(animalId)}
      onDone={() => router.refresh()}
    />
  );
}
