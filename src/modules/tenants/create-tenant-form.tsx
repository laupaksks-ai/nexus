"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { slugify } from "@/lib/utils";
import { AR_PROVINCES } from "@/lib/validation/schemas";
import { createTenantAction } from "@/modules/tenants/actions";

export function CreateTenantForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(createTenantAction, {
    onSuccess: () => {
      router.replace("/dashboard");
      router.refresh();
    },
  });

  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Nombre del negocio" htmlFor="name" error={fieldErrors.name}>
        <Input
          id="name"
          name="name"
          required
          value={name}
          placeholder="Ej.: Servicio Técnico Centro"
          autoComplete="organization"
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
        />
      </FormField>
      <FormField label="Identificador" htmlFor="slug" error={fieldErrors.slug} hint="Único en NEXUS. Solo minúsculas, números y guiones.">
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
      <FormField label="Teléfono o WhatsApp del local (opcional)" htmlFor="phone" error={fieldErrors.phone}>
        <Input id="phone" name="phone" type="tel" inputMode="tel" maxLength={40} autoComplete="tel" />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Ciudad (opcional)" htmlFor="city" error={fieldErrors.city}>
          <Input id="city" name="city" maxLength={80} autoComplete="address-level2" />
        </FormField>
        <FormField label="Provincia (opcional)" htmlFor="province" error={fieldErrors.province}>
          <NativeSelect id="province" name="province" defaultValue="">
            <option value="">Sin especificar</option>
            {AR_PROVINCES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </div>
      <SubmitButton pending={pending} className="mt-2 w-full">
        Crear negocio y empezar la prueba
      </SubmitButton>
    </form>
  );
}
