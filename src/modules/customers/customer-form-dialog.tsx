"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { createCustomerAction, updateCustomerAction } from "@/modules/customers/actions";
import type { Customer } from "@/types/domain";

export function CustomerFormDialog({ trigger, customer, autoOpenParam }: { trigger: ReactNode; customer?: Customer; autoOpenParam?: boolean }) {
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
  const close = (v: boolean) => {
    setOpen(v);
    if (!v && params.get("new")) router.replace(pathname);
  };
  const action = customer ? updateCustomerAction.bind(null, customer.id) : createCustomerAction;
  const { run, pending, fieldErrors } = useServerAction(action as (fd: FormData) => ReturnType<typeof updateCustomerAction>, { onSuccess: () => close(false) });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{customer ? "Editar cliente" : "Nuevo cliente"}</DialogTitle>
          <DialogDescription>Los datos de contacto se usan solo dentro de tu empresa.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
          <FormField label="Nombre o razón social" htmlFor="name" error={fieldErrors.name}>
            <Input id="name" name="name" required maxLength={120} defaultValue={customer?.name} autoFocus />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Email" htmlFor="email" error={fieldErrors.email}>
              <Input id="email" name="email" type="email" defaultValue={customer?.email ?? ""} />
            </FormField>
            <FormField label="Teléfono" htmlFor="phone" error={fieldErrors.phone}>
              <Input id="phone" name="phone" type="tel" maxLength={40} defaultValue={customer?.phone ?? ""} />
            </FormField>
            <FormField label="Empresa" htmlFor="company" error={fieldErrors.company}>
              <Input id="company" name="company" maxLength={120} defaultValue={customer?.company ?? ""} />
            </FormField>
            <FormField label="CUIT / DNI" htmlFor="tax_id" error={fieldErrors.tax_id}>
              <Input id="tax_id" name="tax_id" maxLength={20} defaultValue={customer?.tax_id ?? ""} />
            </FormField>
          </div>
          <FormField label="Dirección" htmlFor="address" error={fieldErrors.address}>
            <Input id="address" name="address" maxLength={200} defaultValue={customer?.address ?? ""} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <FormField label="Etiquetas" htmlFor="tags" hint="Separadas por coma: mayorista, vip…" error={fieldErrors.tags}>
              <Input id="tags" name="tags" defaultValue={customer?.tags.join(", ") ?? ""} />
            </FormField>
            <FormField label="Estado" htmlFor="status">
              <NativeSelect id="status" name="status" defaultValue={customer?.status ?? "active"}>
                <option value="active">Activo</option>
                <option value="archived">Archivado</option>
              </NativeSelect>
            </FormField>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>{customer ? "Guardar" : "Crear cliente"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
