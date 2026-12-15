"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Smartphone, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { cn } from "@/lib/utils";
import { listCustomerDevicesAction, type CustomerOption, type DeviceOption } from "@/modules/customers/actions";
import { CustomerForm } from "@/modules/customers/customer-form";
import { CustomerPicker } from "@/modules/customers/customer-picker";
import { createRepairOrderAction } from "./actions";

export interface Option {
  id: string;
  name: string;
}

export function NewRepairForm({
  initialCustomer,
  technicians,
  policies,
  canCreateCustomer,
  receiptTerms,
  defaultTechnician,
}: {
  initialCustomer: CustomerOption | null;
  technicians: Option[];
  policies: (Option & { days: number; is_default: boolean })[];
  canCreateCustomer: boolean;
  receiptTerms: string | null;
  defaultTechnician: string | null;
}) {
  const router = useRouter();
  const [customer, setCustomer] = useState<CustomerOption | null>(initialCustomer);
  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [deviceId, setDeviceId] = useState<string>("new");
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(createRepairOrderAction);

  useEffect(() => {
    let cancelled = false;
    if (!customer) return;
    listCustomerDevicesAction(customer.id).then((r) => {
      if (cancelled || !r.ok) return;
      setDevices(r.data);
      setDeviceId(r.data[0]?.id ?? "new");
    });
    return () => {
      cancelled = true;
    };
  }, [customer]);

  const selectCustomer = (c: CustomerOption | null) => {
    setCustomer(c);
    setDevices([]);
    setDeviceId("new");
  };

  const defaultPolicy = policies.find((p) => p.is_default)?.id ?? "";

  return (
    <>
      <Dialog open={newCustomerOpen} onOpenChange={setNewCustomerOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nuevo cliente</DialogTitle>
            <DialogDescription>Te avisamos si ya existe alguien con el mismo teléfono o un nombre parecido.</DialogDescription>
          </DialogHeader>
          <CustomerForm
            onCreated={(c) => {
              selectCustomer(c);
              setNewCustomerOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
      <form
        noValidate
        className="grid gap-4"
        action={async (fd) => {
          const r = await run(fd);
          if (r.ok) router.push(`/repairs/${r.data.id}`);
        }}
      >
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle>1. Cliente</CardTitle>
              <CardDescription>Buscá por nombre o teléfono en cualquier formato.</CardDescription>
            </div>
            {canCreateCustomer ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setNewCustomerOpen(true)}>
                <UserPlus /> Nuevo cliente
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            <CustomerPicker name="customer_id" value={customer} onChange={selectCustomer} autoFocus={!initialCustomer} />
            {fieldErrors.customer_id ? <p className="mt-1 text-xs text-destructive">Elegí el cliente.</p> : null}
          </CardContent>
        </Card>

        <Card className={cn(!customer && "pointer-events-none opacity-50")} aria-disabled={!customer}>
          <CardHeader>
            <CardTitle>2. Equipo</CardTitle>
            <CardDescription>No se registran contraseñas ni patrones de desbloqueo.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {devices.length > 0 ? (
              <div role="radiogroup" aria-label="Equipo del cliente" className="grid gap-2 sm:grid-cols-2">
                {devices.map((d) => (
                  <label
                    key={d.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm",
                      deviceId === d.id ? "border-primary bg-primary/10" : "border-border",
                    )}
                  >
                    <input
                      type="radio"
                      name="device_id"
                      value={d.id}
                      checked={deviceId === d.id}
                      onChange={() => setDeviceId(d.id)}
                      className="accent-[var(--primary)]"
                    />
                    <Smartphone className="size-4 text-muted-foreground" />
                    <span>
                      <span className="font-medium">
                        {d.brand} {d.model}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {[d.color, d.imei_last4 ? `IMEI •••• ${d.imei_last4}` : null].filter(Boolean).join(" · ") || "Sin datos adicionales"}
                      </span>
                    </span>
                  </label>
                ))}
                <label
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm",
                    deviceId === "new" ? "border-primary bg-primary/10" : "border-border",
                  )}
                >
                  <input
                    type="radio"
                    name="device_id"
                    value=""
                    checked={deviceId === "new"}
                    onChange={() => setDeviceId("new")}
                    className="accent-[var(--primary)]"
                  />
                  <span className="font-medium">Otro equipo</span>
                </label>
              </div>
            ) : null}
            {deviceId === "new" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label="Marca" htmlFor="device.brand" error={fieldErrors["device.brand"]}>
                  <Input id="device.brand" name="device.brand" required maxLength={60} placeholder="Samsung, Apple, Motorola…" />
                </FormField>
                <FormField label="Modelo" htmlFor="device.model" error={fieldErrors["device.model"]}>
                  <Input id="device.model" name="device.model" required maxLength={80} placeholder="Galaxy A54" />
                </FormField>
                <FormField label="Color" htmlFor="device.color" error={fieldErrors["device.color"]}>
                  <Input id="device.color" name="device.color" maxLength={40} />
                </FormField>
                <FormField label="IMEI (opcional)" htmlFor="device.imei" error={fieldErrors["device.imei"]} hint="*#06# en el teléfono">
                  <Input id="device.imei" name="device.imei" inputMode="numeric" maxLength={20} autoComplete="off" />
                </FormField>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className={cn(!customer && "pointer-events-none opacity-50")}>
          <CardHeader>
            <CardTitle>3. Recepción</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <FormField label="Falla informada por el cliente" htmlFor="reported_issue" error={fieldErrors.reported_issue} className="sm:col-span-2">
              <Textarea id="reported_issue" name="reported_issue" rows={3} required maxLength={2000} placeholder="No carga, pantalla rota, se mojó…" />
            </FormField>
            <FormField label="Estado al ingresar" htmlFor="intake_condition" error={fieldErrors.intake_condition} hint="Golpes, rayas, tapa, enciende o no…">
              <Textarea id="intake_condition" name="intake_condition" rows={2} maxLength={2000} />
            </FormField>
            <FormField label="Accesorios que deja" htmlFor="accessories" error={fieldErrors.accessories}>
              <Textarea id="accessories" name="accessories" rows={2} maxLength={300} placeholder="Funda, cargador, chip…" />
            </FormField>
            <FormField label="Tipo de servicio" htmlFor="service_type" error={fieldErrors.service_type}>
              <Input id="service_type" name="service_type" maxLength={80} placeholder="Cambio de módulo, batería, pin de carga…" />
            </FormField>
            <FormField label="Presupuesto (opcional)" htmlFor="quoted_price" error={fieldErrors.quoted_price} hint="Podés cargarlo después del diagnóstico.">
              <Input id="quoted_price" name="quoted_price" inputMode="decimal" placeholder="$ 0" />
            </FormField>
            <FormField label="Entrega estimada" htmlFor="estimated_delivery_at" error={fieldErrors.estimated_delivery_at}>
              <Input id="estimated_delivery_at" name="estimated_delivery_at" type="date" />
            </FormField>
            <FormField label="Técnico asignado" htmlFor="technician_id" error={fieldErrors.technician_id}>
              <NativeSelect id="technician_id" name="technician_id" defaultValue={defaultTechnician ?? ""}>
                <option value="">Sin asignar</option>
                {technicians.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Garantía" htmlFor="warranty_policy_id" error={fieldErrors.warranty_policy_id}>
              <NativeSelect id="warranty_policy_id" name="warranty_policy_id" defaultValue={defaultPolicy}>
                <option value="">Sin garantía</option>
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.days} días)
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField
              label="Teléfono de contacto para esta orden"
              htmlFor="contact_phone"
              error={fieldErrors.contact_phone}
              hint="Si lo dejás vacío se usa el del cliente."
            >
              <Input id="contact_phone" name="contact_phone" type="tel" maxLength={40} />
            </FormField>
            <FormField label="Notas internas" htmlFor="notes" error={fieldErrors.notes} className="sm:col-span-2">
              <Textarea id="notes" name="notes" rows={2} maxLength={4000} />
            </FormField>
            <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm sm:col-span-2">
              <input type="checkbox" name="customer_accepted" className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                <span className="font-medium">El cliente aceptó las condiciones de recepción</span>
                <span className="block whitespace-pre-wrap text-muted-foreground">
                  {receiptTerms || "Todavía no cargaste condiciones del comprobante (Configuración → Negocio)."}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">También podés pedirle la firma en pantalla desde la orden.</span>
              </span>
            </label>
          </CardContent>
        </Card>

        <div>
          <SubmitButton pending={pending} disabled={!customer}>
            Crear orden
          </SubmitButton>
        </div>
      </form>
    </>
  );
}
