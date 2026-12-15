"use client";

import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { archiveCustomerAction, saveCustomerAction } from "@/modules/customers/actions";

export interface CustomerDetail {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  birthday: string | null;
  notes: string | null;
  preferences: string | null;
  preferred_employee_id: string | null;
  marketing_consent: boolean;
  archived_at: string | null;
}

export function CustomerForm({ customer, employees, readOnly }: { customer: CustomerDetail; employees: { id: string; name: string }[]; readOnly: boolean }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(saveCustomerAction, { onSuccess: () => router.refresh() });
  return (
    <form action={(fd) => void run(customer.id, fd)} className="grid gap-4" noValidate>
      <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-2">
        <FormField label="Nombre" htmlFor="c-name" error={fieldErrors.full_name}>
          <Input id="c-name" name="full_name" defaultValue={customer.full_name} required maxLength={120} />
        </FormField>
        <FormField label="Teléfono" htmlFor="c-phone" error={fieldErrors.phone}>
          <Input id="c-phone" name="phone" type="tel" defaultValue={customer.phone} required />
        </FormField>
        <FormField label="Correo" htmlFor="c-email" error={fieldErrors.email}>
          <Input id="c-email" name="email" type="email" defaultValue={customer.email ?? ""} />
        </FormField>
        <FormField label="Cumpleaños" htmlFor="c-bday" error={fieldErrors.birthday}>
          <Input id="c-bday" name="birthday" type="date" defaultValue={customer.birthday ?? ""} />
        </FormField>
        <FormField label="Barbero preferido" htmlFor="c-pref" error={fieldErrors.preferred_employee_id}>
          <NativeSelect id="c-pref" name="preferred_employee_id" defaultValue={customer.preferred_employee_id ?? ""}>
            <option value="">Sin preferencia</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Preferencias" htmlFor="c-prefs" error={fieldErrors.preferences} hint="Ej.: fade bajo, número 2 a los costados.">
          <Input id="c-prefs" name="preferences" defaultValue={customer.preferences ?? ""} maxLength={1000} />
        </FormField>
        <FormField label="Notas internas" htmlFor="c-notes" error={fieldErrors.notes} className="sm:col-span-2">
          <Textarea id="c-notes" name="notes" defaultValue={customer.notes ?? ""} maxLength={2000} rows={3} />
        </FormField>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="marketing_consent" defaultChecked={customer.marketing_consent} className="mt-0.5 size-4 accent-zinc-200" />
          <span>
            Acepta recibir promociones y recordatorios de marketing
            <span className="block text-xs text-muted-foreground">Marcalo solo con su consentimiento expreso. Los recordatorios de turnos no requieren este permiso.</span>
          </span>
        </label>
      </fieldset>
      {readOnly ? null : (
        <SubmitButton pending={pending} className="justify-self-start">
          Guardar ficha
        </SubmitButton>
      )}
    </form>
  );
}

export function ArchiveCustomerButton({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="outline" size="sm">
          {archived ? <ArchiveRestore /> : <Archive />} {archived ? "Restaurar" : "Archivar"}
        </Button>
      }
      title={archived ? "¿Restaurar cliente?" : "¿Archivar cliente?"}
      description={archived ? "Vuelve a aparecer en el listado y en las búsquedas." : "Deja de aparecer en listados y búsquedas. Su historial de turnos y pagos se conserva."}
      confirmLabel={archived ? "Restaurar" : "Archivar"}
      destructive={!archived}
      action={() => archiveCustomerAction(id, !archived)}
      onDone={() => router.refresh()}
    />
  );
}
