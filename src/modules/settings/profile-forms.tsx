"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { changePasswordAction, updateProfileAction } from "@/modules/auth/actions";

export function ProfileForm({ fullName, email, professionalId }: { fullName: string; email: string; professionalId?: string | null }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updateProfileAction, { onSuccess: () => router.refresh() });
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Nombre completo" htmlFor="fullName" error={fieldErrors.fullName}>
        <Input id="fullName" name="fullName" defaultValue={fullName} required maxLength={120} autoComplete="name" />
      </FormField>
      <FormField
        label="Matrícula profesional (opcional)"
        htmlFor="professional_id"
        error={fieldErrors.professional_id}
        hint="Solo si sos profesional veterinario/a. Se muestra al validar protocolos o reglas clínicas."
      >
        <Input id="professional_id" name="professional_id" defaultValue={professionalId ?? ""} maxLength={60} />
      </FormField>
      <FormField label="Correo electrónico" htmlFor="email" hint="Es tu usuario de acceso. No se puede cambiar desde aquí.">
        <Input id="email" value={email} readOnly disabled />
      </FormField>
      <div>
        <SubmitButton pending={pending}>Guardar perfil</SubmitButton>
      </div>
    </form>
  );
}

export function ChangePasswordForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const { run, pending, fieldErrors } = useServerAction(changePasswordAction, { onSuccess: () => formRef.current?.reset() });
  return (
    <form ref={formRef} action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Contraseña actual" htmlFor="current" error={fieldErrors.current}>
        <Input id="current" name="current" type="password" required autoComplete="current-password" />
      </FormField>
      <FormField label="Nueva contraseña" htmlFor="password" error={fieldErrors.password} hint="Mínimo 8 caracteres, con letras y números.">
        <Input id="password" name="password" type="password" required autoComplete="new-password" />
      </FormField>
      <FormField label="Repetir nueva contraseña" htmlFor="confirm" error={fieldErrors.confirm}>
        <Input id="confirm" name="confirm" type="password" required autoComplete="new-password" />
      </FormField>
      <div>
        <SubmitButton pending={pending}>Cambiar contraseña</SubmitButton>
      </div>
    </form>
  );
}
