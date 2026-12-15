"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { registerPurchaseAction } from "./actions";
import { LineItemsEditor, linesError, linesPayload, type Line } from "./line-items";
import { MethodSelect, type MethodOption } from "./method-select";

export function PurchaseForm({
  suppliers,
  methods,
  cashOpen,
  today,
  canPay,
}: {
  suppliers: { id: string; name: string }[];
  methods: MethodOption[];
  cashOpen: boolean;
  today: string;
  /** Puede registrar el egreso (permiso de gastos). */
  canPay: boolean;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const { run, pending, fieldErrors } = useServerAction(registerPurchaseAction);
  return (
    <form
      noValidate
      className="grid gap-6 lg:grid-cols-[1fr_340px]"
      action={async (fd) => {
        fd.set("items", JSON.stringify(linesPayload(lines, "purchase")));
        const r = await run(fd);
        if (r.ok) router.push(`/inventory/purchases/${r.data.id}`);
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle>Productos recibidos</CardTitle>
        </CardHeader>
        <CardContent>
          <LineItemsEditor mode="purchase" lines={lines} onChange={setLines} error={linesError(fieldErrors)} />
          <p className="mt-2 text-xs text-muted-foreground">El costo de cada unidad actualiza el costo promedio del producto. Si el producto no existe, crealo antes en Inventario.</p>
        </CardContent>
      </Card>
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Datos de la compra</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <FormField label="Proveedor" htmlFor="supplier_id" error={fieldErrors.supplier_id}>
            <NativeSelect id="supplier_id" name="supplier_id" defaultValue="">
              <option value="">Sin proveedor</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Fecha" htmlFor="purchased_at" error={fieldErrors.purchased_at}>
              <Input id="purchased_at" name="purchased_at" type="date" defaultValue={today} max={today} required />
            </FormField>
            <FormField label="Factura / remito" htmlFor="invoice_ref" error={fieldErrors.invoice_ref}>
              <Input id="invoice_ref" name="invoice_ref" maxLength={60} autoComplete="off" />
            </FormField>
          </div>
          {canPay ? (
            <MethodSelect name="paid_method_id" label="¿Se pagó?" methods={methods} cashOpen={cashOpen} allowEmpty="Todavía no (solo ingresa stock)" error={fieldErrors.paid_method_id} />
          ) : (
            <p className="text-xs text-muted-foreground">El pago al proveedor lo registra alguien con permiso de gastos.</p>
          )}
          <FormField label="Notas" htmlFor="notes" error={fieldErrors.notes}>
            <Textarea id="notes" name="notes" rows={2} maxLength={1000} />
          </FormField>
          <SubmitButton pending={pending} disabled={lines.length === 0}>
            Registrar compra
          </SubmitButton>
        </CardContent>
      </Card>
    </form>
  );
}
