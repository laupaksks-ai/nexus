"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Save } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { saveSupplierAction } from "@/modules/catalog/actions";
import type { Supplier } from "@/types/domain";

export function SupplierDialog({ supplier, trigger }: { supplier?: Supplier; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const save = useServerAction(saveSupplierAction.bind(null, supplier?.id ?? null), {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const err = save.fieldErrors;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{supplier ? "Editar proveedor" : "Nuevo proveedor"}</DialogTitle>
          <DialogDescription>Datos de contacto para pedidos y pagos.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void save.run(fd)} className="grid gap-3 sm:grid-cols-2" noValidate>
          <FormField label="Nombre comercial" htmlFor="s-name" error={err.name} className="sm:col-span-2">
            <Input id="s-name" name="name" defaultValue={supplier?.name} maxLength={100} autoFocus />
          </FormField>
          <FormField label="Contacto" htmlFor="s-contact" error={err.contact_name}>
            <Input id="s-contact" name="contact_name" defaultValue={supplier?.contact_name ?? ""} maxLength={100} />
          </FormField>
          <FormField label="Teléfono / WhatsApp" htmlFor="s-phone" error={err.phone}>
            <Input id="s-phone" name="phone" type="tel" defaultValue={supplier?.phone ?? ""} maxLength={40} />
          </FormField>
          <FormField label="Correo" htmlFor="s-email" error={err.email}>
            <Input id="s-email" name="email" type="email" defaultValue={supplier?.email ?? ""} />
          </FormField>
          <FormField label="CUIT" htmlFor="s-tax" error={err.tax_id}>
            <Input id="s-tax" name="tax_id" defaultValue={supplier?.tax_id ?? ""} maxLength={20} />
          </FormField>
          <FormField label="Dirección" htmlFor="s-address" error={err.address} className="sm:col-span-2">
            <Input id="s-address" name="address" defaultValue={supplier?.address ?? ""} maxLength={200} />
          </FormField>
          <FormField label="Notas" htmlFor="s-notes" error={err.notes} className="sm:col-span-2">
            <Textarea id="s-notes" name="notes" defaultValue={supplier?.notes ?? ""} maxLength={1000} rows={2} placeholder="Días de visita, condiciones de pago…" />
          </FormField>
          <DialogFooter className="sm:col-span-2">
            <SubmitButton pending={save.pending}>
              <Save /> Guardar
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
