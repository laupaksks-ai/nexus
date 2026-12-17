"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatNumber } from "@/lib/format";
import { NOTIFICATION_KINDS, TIMEZONES } from "@/lib/validation/schemas";
import { updateBusinessRulesAction, updateOrganizationAction } from "@/modules/organizations/actions";
import type { Organization } from "@/types/domain";

export function OrganizationForm({ org }: { org: Organization }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updateOrganizationAction, { onSuccess: () => router.refresh() });
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <FormField label="Nombre comercial" htmlFor="name" error={fieldErrors.name}>
        <Input id="name" name="name" defaultValue={org.name} required maxLength={80} />
      </FormField>
      <FormField label="Razón social" htmlFor="legal_name" error={fieldErrors.legal_name}>
        <Input id="legal_name" name="legal_name" defaultValue={org.legal_name ?? ""} maxLength={120} />
      </FormField>
      <FormField label="CUIT" htmlFor="tax_id" error={fieldErrors.tax_id} hint="Dato informativo para los comprobantes internos.">
        <Input id="tax_id" name="tax_id" defaultValue={org.tax_id ?? ""} inputMode="numeric" placeholder="20-12345678-9" maxLength={13} />
      </FormField>
      <FormField label="Teléfono" htmlFor="phone" error={fieldErrors.phone}>
        <Input id="phone" name="phone" defaultValue={org.phone ?? ""} maxLength={40} inputMode="tel" />
      </FormField>
      <FormField label="Dirección" htmlFor="address" error={fieldErrors.address} className="sm:col-span-2">
        <Input id="address" name="address" defaultValue={org.address ?? ""} maxLength={200} />
      </FormField>
      <FormField label="Zona horaria" htmlFor="timezone" error={fieldErrors.timezone} hint="Define el día de cada venta y los cierres diarios.">
        <NativeSelect id="timezone" name="timezone" defaultValue={org.timezone}>
          {TIMEZONES.map((tz) => (
            <option key={tz} value={tz}>
              {tz.replace("America/Argentina/", "").replaceAll("_", " ")}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Moneda" htmlFor="currency" hint="Pesos argentinos.">
        <Input id="currency" value={`${org.currency} — $`} readOnly disabled />
      </FormField>
      <FormField label="Pie del comprobante interno" htmlFor="receipt_footer" error={fieldErrors.receipt_footer} className="sm:col-span-2" hint="Por ejemplo: ¡Gracias por tu compra!">
        <Textarea id="receipt_footer" name="receipt_footer" defaultValue={org.receipt_footer ?? ""} maxLength={300} rows={2} />
      </FormField>
      <div className="sm:col-span-2">
        <SubmitButton pending={pending}>Guardar datos</SubmitButton>
      </div>
    </form>
  );
}

export const NOTIFICATION_LABELS: Record<(typeof NOTIFICATION_KINDS)[number], string> = {
  low_stock: "Stock bajo",
  out_of_stock: "Productos agotados",
  expiring: "Próximos vencimientos",
  expired: "Productos vencidos",
  cash_difference: "Diferencias de caja",
  overdue_credit: "Fiados vencidos",
  high_expense: "Gastos elevados",
  no_movement: "Productos sin ventas",
};

export function BusinessRulesForm({ org }: { org: Organization }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updateBusinessRulesAction, { onSuccess: () => router.refresh() });
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
      <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm sm:col-span-2">
        <input type="checkbox" name="allow_negative_stock" defaultChecked={org.allow_negative_stock} className="mt-0.5 size-4 accent-[var(--primary)]" />
        <span>
          <span className="font-medium">Permitir vender sin stock registrado</span>
          <span className="block text-muted-foreground">Desactivado (recomendado): el sistema impide vender más de lo que hay y te obliga a cargar la mercadería.</span>
        </span>
      </label>
      <FormField label="Avisar vencimientos con (días)" htmlFor="expiry_warning_days" error={fieldErrors.expiry_warning_days}>
        <Input id="expiry_warning_days" name="expiry_warning_days" type="number" min={1} max={365} defaultValue={org.expiry_warning_days} />
      </FormField>
      <FormField label="Producto sin movimiento después de (días)" htmlFor="no_movement_days" error={fieldErrors.no_movement_days}>
        <Input id="no_movement_days" name="no_movement_days" type="number" min={7} max={365} defaultValue={org.no_movement_days} />
      </FormField>
      <FormField label="Plazo de los fiados (días)" htmlFor="credit_due_days" error={fieldErrors.credit_due_days} hint="Se puede cambiar por cliente.">
        <Input id="credit_due_days" name="credit_due_days" type="number" min={1} max={365} defaultValue={org.credit_due_days} />
      </FormField>
      <FormField label="Tolerancia de diferencia de caja ($)" htmlFor="cash_diff_tolerance" error={fieldErrors.cash_diff_tolerance} hint="Diferencias mayores exigen una observación al cerrar.">
        <Input id="cash_diff_tolerance" name="cash_diff_tolerance" inputMode="decimal" defaultValue={formatNumber(org.cash_diff_tolerance)} />
      </FormField>
      <FormField label="Alertar gastos desde ($)" htmlFor="expense_alert_amount" error={fieldErrors.expense_alert_amount} hint="Vacío: sin alerta de gastos elevados.">
        <Input id="expense_alert_amount" name="expense_alert_amount" inputMode="decimal" defaultValue={org.expense_alert_amount ? formatNumber(org.expense_alert_amount) : ""} />
      </FormField>
      <fieldset className="grid gap-2 sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">Notificaciones activas</legend>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {NOTIFICATION_KINDS.map((k) => (
            <label key={k} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <input type="checkbox" name="notify_kinds" value={k} defaultChecked={org.notify_kinds.includes(k)} className="size-4 accent-[var(--primary)]" />
              {NOTIFICATION_LABELS[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="sm:col-span-2">
        <SubmitButton pending={pending}>Guardar reglas</SubmitButton>
      </div>
    </form>
  );
}
