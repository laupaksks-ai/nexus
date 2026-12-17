"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { slugify } from "@/lib/utils";
import { createOrganizationAction } from "@/modules/organizations/actions";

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
      <FormField label="Nombre del comercio" htmlFor="name" error={fieldErrors.name}>
        <Input
          id="name"
          name="name"
          required
          value={name}
          placeholder="Ej.: Kiosco Don Pepe"
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
      </FormField>
      <FormField label="Identificador" htmlFor="slug" error={fieldErrors.slug} hint="Uso interno. Solo minúsculas, números y guiones.">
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
      <p className="text-xs text-muted-foreground">
        Se crea configurado para Argentina (pesos, zona horaria de Córdoba) con medios de pago, categorías y una caja listos para usar. Todo se puede cambiar después.
      </p>
      <SubmitButton pending={pending} className="mt-1 w-full">
        Crear comercio
      </SubmitButton>
    </form>
  );
}
