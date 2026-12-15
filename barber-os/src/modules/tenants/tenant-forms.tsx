"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { slugify } from "@/lib/slug";
import { TIMEZONES } from "@/lib/validation/schemas";
import { createDemoTenantAction, createTenantAction, updateTenantAction } from "@/modules/tenants/actions";
import type { Tenant } from "@/types/domain";
import { formatPhone } from "@/lib/phone";

export function CreateTenantForm({ appUrl }: { appUrl: string }) {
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
  const host = appUrl.replace(/^https?:\/\//, "");
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Nombre de la barbería" htmlFor="name" error={fieldErrors.name}>
        <Input
          id="name"
          name="name"
          required
          maxLength={80}
          autoComplete="organization"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugTouched) setSlug(slugify(e.target.value));
          }}
          placeholder="Ej.: Barbería Don Pepe"
        />
      </FormField>
      <FormField label="Enlace de reservas" htmlFor="slug" error={fieldErrors.slug} hint={`${host}/b/${slug || "tu-barberia"}`}>
        <Input
          id="slug"
          name="slug"
          required
          maxLength={48}
          value={slug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value.toLowerCase());
          }}
          autoCapitalize="none"
          spellCheck={false}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Teléfono / WhatsApp" htmlFor="phone" error={fieldErrors.phone} hint="Con código de área, sin 0 ni 15.">
          <Input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="11 2345 6789" />
        </FormField>
        <FormField label="Ciudad" htmlFor="city" error={fieldErrors.city}>
          <Input id="city" name="city" maxLength={80} autoComplete="address-level2" />
        </FormField>
      </div>
      <FormField label="Dirección" htmlFor="address" error={fieldErrors.address}>
        <Input id="address" name="address" maxLength={200} autoComplete="street-address" />
      </FormField>
      <FormField label="Zona horaria" htmlFor="timezone" error={fieldErrors.timezone}>
        <NativeSelect id="timezone" name="timezone" defaultValue="America/Argentina/Buenos_Aires">
          {TIMEZONES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <label className="flex items-start gap-2.5 rounded-lg border border-border bg-card/50 p-3 text-sm">
        <input type="checkbox" name="ownerIsBarber" defaultChecked className="mt-0.5 size-4 shrink-0 accent-zinc-200" />
        <span>
          Yo también atiendo clientes
          <span className="block text-xs text-muted-foreground">Te agregamos como barbero para que tengas tu propia agenda.</span>
        </span>
      </label>
      <SubmitButton pending={pending} size="lg" className="w-full">
        Crear barbería y empezar la prueba
      </SubmitButton>
    </form>
  );
}

export function CreateDemoButton() {
  const router = useRouter();
  const { run, pending } = useServerAction(createDemoTenantAction, {
    onSuccess: () => {
      router.replace("/dashboard");
      router.refresh();
    },
  });
  return (
    <Button type="button" variant="outline" className="w-full" disabled={pending} onClick={() => void run()}>
      <Sparkles />
      {pending ? "Creando demostración…" : "Explorar con datos de demostración"}
    </Button>
  );
}

export function TenantSettingsForm({ tenant, canEdit, appUrl }: { tenant: Tenant; canEdit: boolean; appUrl: string }) {
  const router = useRouter();
  const [slug, setSlug] = useState(tenant.slug);
  const { run, pending, fieldErrors } = useServerAction(updateTenantAction, { onSuccess: () => router.refresh() });
  const host = appUrl.replace(/^https?:\/\//, "");
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <fieldset disabled={!canEdit || pending} className="grid gap-4 disabled:opacity-80">
        <FormField label="Nombre" htmlFor="name" error={fieldErrors.name}>
          <Input id="name" name="name" defaultValue={tenant.name} required maxLength={80} />
        </FormField>
        <FormField label="Enlace de reservas" htmlFor="slug" error={fieldErrors.slug} hint={`${host}/b/${slug}`}>
          <Input id="slug" name="slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} required maxLength={48} autoCapitalize="none" spellCheck={false} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Teléfono / WhatsApp" htmlFor="phone" error={fieldErrors.phone}>
            <Input id="phone" name="phone" type="tel" defaultValue={formatPhone(tenant.phone)} />
          </FormField>
          <FormField label="Correo" htmlFor="email" error={fieldErrors.email}>
            <Input id="email" name="email" type="email" defaultValue={tenant.email ?? ""} />
          </FormField>
          <FormField label="Dirección" htmlFor="address" error={fieldErrors.address}>
            <Input id="address" name="address" defaultValue={tenant.address ?? ""} maxLength={200} />
          </FormField>
          <FormField label="Ciudad" htmlFor="city" error={fieldErrors.city}>
            <Input id="city" name="city" defaultValue={tenant.city ?? ""} maxLength={80} />
          </FormField>
        </div>
        <FormField label="Zona horaria" htmlFor="timezone" error={fieldErrors.timezone}>
          <NativeSelect id="timezone" name="timezone" defaultValue={tenant.timezone}>
            {TIMEZONES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </fieldset>
      {canEdit ? (
        <div className="flex justify-end">
          <SubmitButton pending={pending}>Guardar cambios</SubmitButton>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Solo el dueño o el encargado pueden editar estos datos.</p>
      )}
    </form>
  );
}
