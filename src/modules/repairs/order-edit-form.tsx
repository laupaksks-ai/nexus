"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { updateRepairOrderAction } from "./actions";

export interface OrderEditValues {
  id: string;
  contact_phone: string | null;
  reported_issue: string;
  intake_condition: string | null;
  accessories: string | null;
  diagnosis: string | null;
  work_performed: string | null;
  service_type: string | null;
  labor_cost: number;
  quoted_price: number | null;
  final_price: number | null;
  technician_id: string | null;
  estimated_delivery_date: string;
  warranty_policy_id: string | null;
  notes: string | null;
}

const num = (v: number | null) => (v === null ? "" : String(v).replace(".", ","));

/** Datos editables de la orden. Cerrada (entregada/cancelada) solo admite notas: la base lo impide igual. */
export function OrderEditForm({
  order,
  technicians,
  policies,
  locked,
  readOnly,
}: {
  order: OrderEditValues;
  technicians: { id: string; name: string }[];
  policies: { id: string; name: string; days: number }[];
  locked: boolean;
  readOnly: boolean;
}) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updateRepairOrderAction.bind(null, order.id));
  const dis = locked || readOnly;
  return (
    <form
      noValidate
      className="grid gap-3 sm:grid-cols-2"
      action={async (fd) => {
        const r = await run(fd);
        if (r.ok) router.refresh();
      }}
    >
      <fieldset disabled={dis} className="contents">
        <FormField label="Falla informada" htmlFor="reported_issue" error={fieldErrors.reported_issue} className="sm:col-span-2">
          <Textarea id="reported_issue" name="reported_issue" rows={2} defaultValue={order.reported_issue} maxLength={2000} />
        </FormField>
        <FormField label="Diagnóstico" htmlFor="diagnosis" error={fieldErrors.diagnosis}>
          <Textarea id="diagnosis" name="diagnosis" rows={3} defaultValue={order.diagnosis ?? ""} maxLength={4000} />
        </FormField>
        <FormField label="Trabajo realizado" htmlFor="work_performed" error={fieldErrors.work_performed}>
          <Textarea id="work_performed" name="work_performed" rows={3} defaultValue={order.work_performed ?? ""} maxLength={4000} />
        </FormField>
        <FormField label="Presupuesto" htmlFor="quoted_price" error={fieldErrors.quoted_price}>
          <Input id="quoted_price" name="quoted_price" inputMode="decimal" defaultValue={num(order.quoted_price)} />
        </FormField>
        <FormField label="Importe final a cobrar" htmlFor="final_price" error={fieldErrors.final_price} hint="Obligatorio para entregar.">
          <Input id="final_price" name="final_price" inputMode="decimal" defaultValue={num(order.final_price)} />
        </FormField>
        <FormField label="Mano de obra (costo interno)" htmlFor="labor_cost" error={fieldErrors.labor_cost}>
          <Input id="labor_cost" name="labor_cost" inputMode="decimal" defaultValue={num(order.labor_cost)} />
        </FormField>
        <FormField label="Tipo de servicio" htmlFor="service_type" error={fieldErrors.service_type}>
          <Input id="service_type" name="service_type" defaultValue={order.service_type ?? ""} maxLength={80} />
        </FormField>
        <FormField label="Técnico" htmlFor="technician_id" error={fieldErrors.technician_id}>
          <NativeSelect id="technician_id" name="technician_id" defaultValue={order.technician_id ?? ""}>
            <option value="">Sin asignar</option>
            {technicians.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Entrega estimada" htmlFor="estimated_delivery_at" error={fieldErrors.estimated_delivery_at}>
          <Input id="estimated_delivery_at" name="estimated_delivery_at" type="date" defaultValue={order.estimated_delivery_date} />
        </FormField>
        <FormField label="Garantía" htmlFor="warranty_policy_id" error={fieldErrors.warranty_policy_id}>
          <NativeSelect id="warranty_policy_id" name="warranty_policy_id" defaultValue={order.warranty_policy_id ?? ""}>
            <option value="">Sin garantía</option>
            {policies.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.days} días)
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Teléfono de contacto" htmlFor="contact_phone" error={fieldErrors.contact_phone}>
          <Input id="contact_phone" name="contact_phone" type="tel" defaultValue={order.contact_phone ?? ""} maxLength={40} />
        </FormField>
        <FormField label="Estado al ingresar" htmlFor="intake_condition" error={fieldErrors.intake_condition}>
          <Textarea id="intake_condition" name="intake_condition" rows={2} defaultValue={order.intake_condition ?? ""} maxLength={2000} />
        </FormField>
        <FormField label="Accesorios" htmlFor="accessories" error={fieldErrors.accessories}>
          <Textarea id="accessories" name="accessories" rows={2} defaultValue={order.accessories ?? ""} maxLength={300} />
        </FormField>
      </fieldset>
      <fieldset disabled={readOnly} className="contents">
        <FormField label="Notas internas" htmlFor="notes" error={fieldErrors.notes} className="sm:col-span-2">
          <Textarea id="notes" name="notes" rows={2} defaultValue={order.notes ?? ""} maxLength={4000} />
        </FormField>
      </fieldset>
      {readOnly ? null : (
        <div className="flex items-center gap-3 sm:col-span-2">
          <SubmitButton pending={pending}>Guardar datos</SubmitButton>
          {locked ? <span className="text-xs text-muted-foreground">Orden cerrada: solo se pueden editar las notas.</span> : null}
        </div>
      )}
    </form>
  );
}
