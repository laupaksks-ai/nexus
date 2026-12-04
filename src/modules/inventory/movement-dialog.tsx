"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatNumber } from "@/lib/format";
import { registerMovementAction } from "@/modules/inventory/actions";

export interface MovementProduct {
  id: string;
  name: string;
  stock: number;
  unit_cost: number;
  unit: string;
}

export function MovementDialog({ trigger, products, defaultProductId }: { trigger: ReactNode; products: MovementProduct[]; defaultProductId?: string }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState("purchase");
  const [productId, setProductId] = useState(defaultProductId ?? products[0]?.id ?? "");
  const product = products.find((p) => p.id === productId);
  const { run, pending, fieldErrors } = useServerAction(registerMovementAction, { onSuccess: () => setOpen(false) });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar movimiento de stock</DialogTitle>
          <DialogDescription>Las ventas descuentan stock automáticamente. Usá esto para compras, devoluciones y ajustes.</DialogDescription>
        </DialogHeader>
        {products.length === 0 ? (
          <p className="text-sm text-muted-foreground">Primero creá un producto activo.</p>
        ) : (
          <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
            <FormField label="Producto" htmlFor="product_id" error={fieldErrors.product_id}>
              <NativeSelect id="product_id" name="product_id" value={productId} onChange={(e) => setProductId(e.target.value)} disabled={Boolean(defaultProductId)}>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — stock {formatNumber(p.stock)}
                  </option>
                ))}
              </NativeSelect>
              {defaultProductId ? <input type="hidden" name="product_id" value={productId} /> : null}
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Tipo" htmlFor="type">
                <NativeSelect id="type" name="type" value={type} onChange={(e) => setType(e.target.value)}>
                  <option value="purchase">Compra (entrada)</option>
                  <option value="return">Devolución de cliente (entrada)</option>
                  <option value="adjustment_in">Ajuste de entrada</option>
                  <option value="adjustment_out">Ajuste de salida (rotura, pérdida)</option>
                </NativeSelect>
              </FormField>
              <FormField label={`Cantidad${product ? ` (${product.unit})` : ""}`} htmlFor="quantity" error={fieldErrors.quantity}>
                <Input id="quantity" name="quantity" type="number" step="any" min="0" required />
              </FormField>
            </div>
            {type === "purchase" ? (
              <>
                <FormField label="Costo unitario de compra" htmlFor="unit_cost" error={fieldErrors.unit_cost} hint="Actualiza el costo del producto para el cálculo de márgenes.">
                  <Input id="unit_cost" name="unit_cost" type="number" step="0.01" min="0" defaultValue={product?.unit_cost} key={productId} />
                </FormField>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" name="register_expense" defaultChecked className="size-4 accent-[var(--primary)]" />
                  Registrar también el gasto en Finanzas
                </label>
              </>
            ) : null}
            <FormField label="Motivo / referencia" htmlFor="reason" error={fieldErrors.reason}>
              <Input id="reason" name="reason" maxLength={300} placeholder="Ej.: Factura proveedor 0001-0045" />
            </FormField>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <SubmitButton pending={pending}>Registrar</SubmitButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
