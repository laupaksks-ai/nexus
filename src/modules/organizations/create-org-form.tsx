"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { slugify } from "@/lib/utils";
import { createOrganizationAction } from "@/modules/organizations/actions";

export const ORG_KINDS = [
  "Establecimiento ganadero",
  "Tambo",
  "Haras / centro ecuestre",
  "Clínica o consultorio veterinario",
  "Dependencia sanitaria / municipio",
  "Refugio o centro de zoonosis",
  "Cooperativa / asociación",
  "Otro",
] as const;

export function CreateOrgForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(createOrganizationAction, {
    onSuccess: () => {
      router.replace("/dashboard");
      router.refresh();
    },
  });

  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Nombre de la organización" htmlFor="name" error={fieldErrors.name}>
        <Input
          id="name"
          name="name"
          required
          value={name}
          placeholder="Ej.: Dirección de Sanidad Animal — Zona Norte"
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
      </FormField>
      <FormField label="Identificador" htmlFor="slug" error={fieldErrors.slug} hint="Se usa internamente para identificar a la organización.">
        <Input
          id="slug"
          name="slug"
          required
          value={slug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(slugify(e.target.value));
          }}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Tipo" htmlFor="kind" error={fieldErrors.kind}>
          <NativeSelect id="kind" name="kind" defaultValue="">
            <option value="">Sin especificar</option>
            {ORG_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Región o jurisdicción (opcional)" htmlFor="region" error={fieldErrors.region}>
          <Input id="region" name="region" placeholder="Provincia, partido, zona…" maxLength={120} />
        </FormField>
      </div>
      <SubmitButton pending={pending} className="mt-2 w-full">
        Crear organización
      </SubmitButton>
    </form>
  );
}
