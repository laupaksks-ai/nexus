"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { ORG_KINDS } from "@/modules/organizations/create-org-form";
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
        <FormField label="Tipo de organización" htmlFor="kind" error={fieldErrors.kind}>
          <NativeSelect id="kind" name="kind" defaultValue={org.kind ?? ""}>
            <option value="">Sin especificar</option>
            {(org.kind && !(ORG_KINDS as readonly string[]).includes(org.kind) ? [org.kind, ...ORG_KINDS] : ORG_KINDS).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Región / jurisdicción" htmlFor="region" error={fieldErrors.region} hint="Se muestra en los encabezados de los informes.">
          <Input id="region" name="region" defaultValue={org.region ?? ""} maxLength={120} placeholder="Ej.: Provincia de Buenos Aires" />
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
        <p className="text-sm text-muted-foreground sm:col-span-2">Solo administradores pueden editar estos datos.</p>
      ) : (
        <div className="sm:col-span-2">
          <SubmitButton pending={pending}>Guardar cambios</SubmitButton>
        </div>
      )}
    </form>
  );
}
