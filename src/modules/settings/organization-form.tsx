"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { CURRENCIES } from "@/modules/organizations/create-org-form";
import { updateOrganizationAction } from "@/modules/organizations/actions";
import type { Organization } from "@/types/domain";

const TIMEZONES = [
  "America/Argentina/Buenos_Aires",
  "America/Montevideo",
  "America/Santiago",
  "America/Asuncion",
  "America/Sao_Paulo",
  "America/Bogota",
  "America/Lima",
  "America/Mexico_City",
  "Europe/Madrid",
  "UTC",
];

export function OrganizationForm({ org, readOnly }: { org: Organization; readOnly: boolean }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updateOrganizationAction, { onSuccess: () => router.refresh() });
  const tzs = TIMEZONES.includes(org.timezone) ? TIMEZONES : [org.timezone, ...TIMEZONES];
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <fieldset disabled={readOnly} className="contents">
        <FormField label="Nombre" htmlFor="name" error={fieldErrors.name}>
          <Input id="name" name="name" defaultValue={org.name} required maxLength={80} />
        </FormField>
        <FormField label="Rubro" htmlFor="industry" error={fieldErrors.industry}>
          <Input id="industry" name="industry" defaultValue={org.industry ?? ""} maxLength={80} placeholder="Ej.: Indumentaria" />
        </FormField>
        <FormField label="Moneda" htmlFor="currency" error={fieldErrors.currency} hint="Se usa para mostrar importes. No convierte valores existentes.">
          <NativeSelect id="currency" name="currency" defaultValue={org.currency}>
            {CURRENCIES.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Zona horaria" htmlFor="timezone" error={fieldErrors.timezone}>
          <NativeSelect id="timezone" name="timezone" defaultValue={org.timezone}>
            {tzs.map((tz) => (
              <option key={tz} value={tz}>
                {tz.replaceAll("_", " ")}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </fieldset>
      {readOnly ? (
        <p className="text-sm text-muted-foreground sm:col-span-2">Solo propietarios y administradores pueden editar estos datos.</p>
      ) : (
        <div className="sm:col-span-2">
          <SubmitButton pending={pending}>Guardar cambios</SubmitButton>
        </div>
      )}
    </form>
  );
}
