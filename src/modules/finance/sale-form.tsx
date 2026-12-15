"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { CustomerPicker } from "@/modules/customers/customer-picker";
import type { CustomerOption } from "@/modules/customers/actions";
import { createSaleAction } from "./actions";
import { LineItemsEditor, linesError, linesPayload, type Line } from "./line-items";
import { MethodSelect, type MethodOption } from "./method-select";

export function SaleForm({ methods, cashOpen }: { methods: MethodOption[]; cashOpen: boolean }) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<CustomerOption | null>(null);
  // Una clave por venta: un doble envío o un reintento de red no registra dos ventas.
  const [key] = useState(() => crypto.randomUUID());
  const { run, pending, fieldErrors } = useServerAction(createSaleAction);

  return (
    <form
      noValidate
      className="grid gap-6 lg:grid-cols-[1fr_340px]"
      action={async (fd) => {
        fd.set("items", JSON.stringify(linesPayload(lines, "sale")));
        const r = await run(fd);
        if (r.ok) router.push(`/finance/sales/${r.data.id}`);
      }}
    >
      <input type="hidden" name="idempotency_key" value={key} />
      <Card>
        <CardHeader>
          <CardTitle>Ítems</CardTitle>
        </CardHeader>
        <CardContent>
          <LineItemsEditor mode="sale" lines={lines} onChange={setLines} error={linesError(fieldErrors)} />
        </CardContent>
      </Card>
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Cobro</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <FormField label="Cliente (opcional)" htmlFor="customer_search" error={fieldErrors.customer_id}>
            <CustomerPicker id="customer_search" name="customer_id" value={customer} onChange={setCustomer} />
          </FormField>
          <MethodSelect methods={methods} cashOpen={cashOpen} error={fieldErrors.method_id} />
          <FormField label="Notas" htmlFor="notes" error={fieldErrors.notes}>
            <Textarea id="notes" name="notes" rows={2} maxLength={1000} />
          </FormField>
          <p className="text-xs text-muted-foreground">Se registra cobrada por el total. El stock de los productos se descuenta al confirmar.</p>
          <SubmitButton pending={pending} disabled={lines.length === 0}>
            Confirmar venta
          </SubmitButton>
        </CardContent>
      </Card>
    </form>
  );
}
