"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { saveDeviceAction } from "./actions";

export interface DeviceValues {
  id: string;
  brand: string;
  model: string;
  color: string | null;
  /** Solo los últimos 4 dígitos: el IMEI completo no se envía al navegador. */
  imei_last4: string | null;
  serial_number: string | null;
  notes: string | null;
}

export function DeviceDialog({ customerId, device, trigger }: { customerId: string; device?: DeviceValues; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(saveDeviceAction.bind(null, customerId, device?.id ?? null));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{device ? "Editar equipo" : "Agregar equipo"}</DialogTitle>
          <DialogDescription>El IMEI es opcional y se muestra enmascarado. Nunca registres la contraseña o el patrón de desbloqueo.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3 sm:grid-cols-2"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <FormField label="Marca" htmlFor="brand" error={fieldErrors.brand}>
            <Input id="brand" name="brand" defaultValue={device?.brand} required maxLength={60} placeholder="Samsung" />
          </FormField>
          <FormField label="Modelo" htmlFor="model" error={fieldErrors.model}>
            <Input id="model" name="model" defaultValue={device?.model} required maxLength={80} placeholder="Galaxy A54" />
          </FormField>
          <FormField label="Color" htmlFor="color" error={fieldErrors.color}>
            <Input id="color" name="color" defaultValue={device?.color ?? ""} maxLength={40} />
          </FormField>
          <FormField
            label="IMEI"
            htmlFor="imei"
            error={fieldErrors.imei}
            hint={device?.imei_last4 ? `Actual: •••• ${device.imei_last4}. Dejalo vacío para conservarlo.` : "*#06# en el teléfono"}
          >
            <Input id="imei" name="imei" inputMode="numeric" maxLength={20} autoComplete="off" />
            {device?.imei_last4 ? (
              <label className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" name="clear_imei" className="accent-primary" /> Quitar el IMEI registrado
              </label>
            ) : null}
          </FormField>
          <FormField label="N.º de serie" htmlFor="serial_number" error={fieldErrors.serial_number}>
            <Input id="serial_number" name="serial_number" defaultValue={device?.serial_number ?? ""} maxLength={60} autoComplete="off" />
          </FormField>
          <FormField label="Notas" htmlFor="notes" error={fieldErrors.notes} className="sm:col-span-2">
            <Textarea id="notes" name="notes" defaultValue={device?.notes ?? ""} rows={2} maxLength={1000} />
          </FormField>
          <div className="sm:col-span-2">
            <SubmitButton pending={pending}>{device ? "Guardar" : "Agregar equipo"}</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
