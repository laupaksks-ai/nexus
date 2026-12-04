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

export const CURRENCIES = [
  ["ARS", "Peso argentino (ARS)"],
  ["USD", "Dólar estadounidense (USD)"],
  ["UYU", "Peso uruguayo (UYU)"],
  ["CLP", "Peso chileno (CLP)"],
  ["MXN", "Peso mexicano (MXN)"],
  ["COP", "Peso colombiano (COP)"],
  ["PEN", "Sol peruano (PEN)"],
  ["BRL", "Real brasileño (BRL)"],
  ["EUR", "Euro (EUR)"],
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
      <FormField label="Nombre de la empresa" htmlFor="name" error={fieldErrors.name}>
        <Input
          id="name"
          name="name"
          required
          value={name}
          placeholder="Ej.: Café Aurora"
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
      </FormField>
      <FormField label="Identificador" htmlFor="slug" error={fieldErrors.slug} hint="Se usa internamente para identificar tu empresa.">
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
        <FormField label="Moneda" htmlFor="currency" error={fieldErrors.currency}>
          <NativeSelect id="currency" name="currency" defaultValue="ARS">
            {CURRENCIES.map(([code, label]) => (
              <option key={code} value={code}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Rubro (opcional)" htmlFor="industry" error={fieldErrors.industry}>
          <Input id="industry" name="industry" placeholder="Gastronomía, retail…" />
        </FormField>
      </div>
      <SubmitButton pending={pending} className="mt-2 w-full">
        Crear empresa
      </SubmitButton>
    </form>
  );
}
