"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ClipboardEdit } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatDate, formatQty } from "@/lib/format";
import { ADJUSTMENT_OPTIONS } from "@/lib/labels";
import { adjustStockAction } from "@/modules/inventory/actions";
import type { ProductUnit } from "@/types/domain";

export interface AdjustTarget {
  id: string;
  name: string;
  unit: ProductUnit;
  stock: number;
  tracks_expiry: boolean;
}

export interface LotOption {
  id: string;
  lot_code: string | null;
  expires_on: string | null;
  quantity_remaining: number;
}

const OUT_TYPES = new Set(["loss", "breakage", "expired", "supplier_return"]);

export function AdjustStockDialog({
  product,
  lots = [],
  viewCost,
  defaultType = "entry",
  trigger,
}: {
  product: AdjustTarget;
  lots?: LotOption[];
  viewCost: boolean;
  defaultType?: (typeof ADJUSTMENT_OPTIONS)[number]["value"];
  trigger?: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<string>(defaultType);
  const save = useServerAction(adjustStockAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const err = save.fieldErrors;
  const option = ADJUSTMENT_OPTIONS.find((o) => o.value === type)!;
  const isEntry = type === "entry";
  const needsReason = !["entry", "return"].includes(type);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setType(defaultType);
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline">
            <ClipboardEdit /> Mover stock
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Movimiento de inventario</DialogTitle>
          <DialogDescription>
            {product.name} · stock actual <strong className="text-foreground">{formatQty(product.stock, product.unit)}</strong>
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void save.run(fd)} className="grid gap-4" noValidate>
          <input type="hidden" name="product_id" value={product.id} />
          <FormField label="Tipo" htmlFor="adj-type" hint={option.hint}>
            <NativeSelect id="adj-type" name="type" value={type} onChange={(e) => setType(e.target.value)}>
              {ADJUSTMENT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label={type === "count" ? "Cantidad contada" : "Cantidad"} htmlFor="adj-qty" error={err.quantity}>
            <Input id="adj-qty" name="quantity" inputMode="decimal" autoFocus placeholder={type === "adjustment" ? "Ej.: -2" : "0"} />
          </FormField>
          {isEntry ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {viewCost ? (
                <FormField label="Costo unitario" htmlFor="adj-cost" error={err.unit_cost} hint="Opcional.">
                  <Input id="adj-cost" name="unit_cost" inputMode="decimal" placeholder="0,00" />
                </FormField>
              ) : null}
              <FormField label="Lote" htmlFor="adj-lot" error={err.lot_code} hint="Opcional.">
                <Input id="adj-lot" name="lot_code" maxLength={40} />
              </FormField>
              {product.tracks_expiry ? (
                <FormField label="Vencimiento" htmlFor="adj-exp" error={err.expires_on}>
                  <Input id="adj-exp" name="expires_on" type="date" />
                </FormField>
              ) : null}
            </div>
          ) : null}
          {OUT_TYPES.has(type) && lots.length > 0 ? (
            <FormField label="Lote afectado" htmlFor="adj-lotid" hint="Si no elegís, se descuenta del que vence primero.">
              <NativeSelect id="adj-lotid" name="lot_id" defaultValue="">
                <option value="">Automático (vence primero)</option>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.lot_code ?? "Sin código"} · {l.expires_on ? `vence ${formatDate(l.expires_on)}` : "sin vencimiento"} · {formatQty(l.quantity_remaining, product.unit)}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : null}
          <FormField label={needsReason ? "Motivo" : "Observación"} htmlFor="adj-reason" error={err.reason}>
            <Input id="adj-reason" name="reason" maxLength={300} placeholder={needsReason ? "Obligatorio" : "Opcional"} />
          </FormField>
          <DialogFooter>
            <SubmitButton pending={save.pending}>Registrar</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
