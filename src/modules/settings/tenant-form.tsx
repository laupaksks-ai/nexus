"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { AR_PROVINCES, TIMEZONES } from "@/lib/validation/schemas";
import { updateTenantAction } from "@/modules/tenants/actions";
import type { Tenant } from "@/types/domain";

export function TenantForm({ tenant, readOnly }: { tenant: Tenant; readOnly: boolean }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updateTenantAction, { onSuccess: () => router.refresh() });
  const provinces: readonly string[] = tenant.province && !(AR_PROVINCES as readonly string[]).includes(tenant.province) ? [tenant.province, ...AR_PROVINCES] : AR_PROVINCES;
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <fieldset disabled={readOnly} className="contents">
        <FormField label="Nombre comercial" htmlFor="name" error={fieldErrors.name}>
          <Input id="name" name="name" defaultValue={tenant.name} required maxLength={80} />
        </FormField>
        <FormField label="Razón social (opcional)" htmlFor="legal_name" error={fieldErrors.legal_name}>
          <Input id="legal_name" name="legal_name" defaultValue={tenant.legal_name ?? ""} maxLength={120} />
        </FormField>
        <FormField label="CUIT (opcional)" htmlFor="tax_id" error={fieldErrors.tax_id}>
          <Input id="tax_id" name="tax_id" defaultValue={tenant.tax_id ?? ""} inputMode="numeric" maxLength={13} placeholder="20-12345678-9" />
        </FormField>
        <FormField label="Teléfono / WhatsApp del local" htmlFor="phone" error={fieldErrors.phone}>
          <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={tenant.phone ?? ""} maxLength={40} />
        </FormField>
        <FormField label="Correo del local" htmlFor="email" error={fieldErrors.email}>
          <Input id="email" name="email" type="email" defaultValue={tenant.email ?? ""} maxLength={120} />
        </FormField>
        <FormField label="Dirección" htmlFor="address" error={fieldErrors.address}>
          <Input id="address" name="address" defaultValue={tenant.address ?? ""} maxLength={200} />
        </FormField>
        <FormField label="Ciudad" htmlFor="city" error={fieldErrors.city}>
          <Input id="city" name="city" defaultValue={tenant.city ?? ""} maxLength={80} />
        </FormField>
        <FormField label="Provincia" htmlFor="province" error={fieldErrors.province}>
          <NativeSelect id="province" name="province" defaultValue={tenant.province ?? ""}>
            <option value="">Sin especificar</option>
            {provinces.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Zona horaria" htmlFor="timezone" error={fieldErrors.timezone} hint="Define el día y el mes de los reportes y cierres de caja.">
          <NativeSelect id="timezone" name="timezone" defaultValue={tenant.timezone}>
            {TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz.replace("America/Argentina/", "").replaceAll("_", " ")}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Prefijo de órdenes" htmlFor="order_prefix" error={fieldErrors.order_prefix} hint="Ej.: OT → OT-000123. Afecta a las órdenes nuevas.">
          <Input id="order_prefix" name="order_prefix" defaultValue={tenant.order_prefix} maxLength={6} className="uppercase" />
        </FormField>
        <FormField
          label="Condiciones del comprobante de recepción"
          htmlFor="receipt_terms"
          error={fieldErrors.receipt_terms}
          className="sm:col-span-2"
          hint="Se imprimen en el comprobante que firma el cliente (plazos de retiro, responsabilidad por datos, etc.)."
        >
          <Textarea id="receipt_terms" name="receipt_terms" defaultValue={tenant.receipt_terms ?? ""} rows={5} maxLength={4000} />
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
