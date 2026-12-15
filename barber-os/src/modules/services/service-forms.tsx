"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { saveServiceAction, toggleServiceAction } from "@/modules/services/actions";

export interface ServiceRow {
  id: string;
  name: string;
  description: string | null;
  duration_min: number;
  buffer_min: number;
  price: number;
  deposit_amount: number;
  active: boolean;
}

export function ServiceDialog({ service, trigger }: { service?: ServiceRow; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(saveServiceAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const id = service?.id ?? "new";
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{service ? "Editar servicio" : "Nuevo servicio"}</DialogTitle>
          <DialogDescription>La duración y el margen definen los horarios que se ofrecen al reservar.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(service?.id ?? null, fd)} className="grid gap-4" noValidate>
          <FormField label="Nombre" htmlFor={`${id}-name`} error={fieldErrors.name}>
            <Input id={`${id}-name`} name="name" defaultValue={service?.name} required maxLength={80} placeholder="Corte clásico" />
          </FormField>
          <FormField label="Descripción (opcional)" htmlFor={`${id}-desc`} error={fieldErrors.description}>
            <Textarea id={`${id}-desc`} name="description" defaultValue={service?.description ?? ""} maxLength={500} rows={2} />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Duración (min)" htmlFor={`${id}-dur`} error={fieldErrors.duration_min}>
              <Input id={`${id}-dur`} name="duration_min" type="number" inputMode="numeric" min={5} max={480} step={5} defaultValue={service?.duration_min ?? 30} required />
            </FormField>
            <FormField label="Margen posterior (min)" htmlFor={`${id}-buf`} error={fieldErrors.buffer_min} hint="Limpieza o preparación.">
              <Input id={`${id}-buf`} name="buffer_min" type="number" inputMode="numeric" min={0} max={120} step={5} defaultValue={service?.buffer_min ?? 0} />
            </FormField>
            <FormField label="Precio (ARS)" htmlFor={`${id}-price`} error={fieldErrors.price}>
              <Input id={`${id}-price`} name="price" type="number" inputMode="decimal" min={0} step="any" defaultValue={service?.price ?? ""} required />
            </FormField>
            <FormField label="Seña sugerida (ARS)" htmlFor={`${id}-dep`} error={fieldErrors.deposit_amount} hint="Informativa: el cobro online llega con Mercado Pago.">
              <Input id={`${id}-dep`} name="deposit_amount" type="number" inputMode="decimal" min={0} step="any" defaultValue={service?.deposit_amount ?? 0} />
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="active" defaultChecked={service?.active ?? true} className="size-4 accent-zinc-200" />
            Disponible para reservar
          </label>
          <SubmitButton pending={pending}>{service ? "Guardar cambios" : "Crear servicio"}</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ToggleServiceButton({ id, active }: { id: string; active: boolean }) {
  const router = useRouter();
  const { run, pending } = useServerAction(toggleServiceAction, { onSuccess: () => router.refresh() });
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => void run(id, !active)}>
      {active ? "Pausar" : "Activar"}
    </Button>
  );
}
