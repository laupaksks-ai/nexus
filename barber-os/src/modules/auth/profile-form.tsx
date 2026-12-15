"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatPhone } from "@/lib/phone";
import { updateProfileAction } from "@/modules/auth/actions";

export function ProfileForm({ fullName, phone, email }: { fullName: string; phone: string | null; email: string }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updateProfileAction, { onSuccess: () => router.refresh() });
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Correo" htmlFor="email" hint="Es tu usuario para ingresar.">
        <Input id="email" value={email} disabled readOnly />
      </FormField>
      <FormField label="Nombre y apellido" htmlFor="fullName" error={fieldErrors.fullName}>
        <Input id="fullName" name="fullName" defaultValue={fullName} required maxLength={120} autoComplete="name" />
      </FormField>
      <FormField label="Teléfono" htmlFor="phone" error={fieldErrors.phone}>
        <Input id="phone" name="phone" type="tel" defaultValue={formatPhone(phone)} autoComplete="tel" />
      </FormField>
      <div className="flex justify-end">
        <SubmitButton pending={pending}>Guardar</SubmitButton>
      </div>
    </form>
  );
}
