"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { adjustStockAction } from "./actions";

export function AdjustStockDialog({ productId, stock }: { productId: string; stock: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<"in" | "out">("in");
  const { run, pending, fieldErrors } = useServerAction(adjustStockAction.bind(null, productId));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <SlidersHorizontal /> Ajustar stock
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ajustar stock</DialogTitle>
          <DialogDescription>Stock actual: {formatNumber(stock)}. El ajuste queda registrado con su motivo y nunca puede dejar el stock en negativo.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <input type="hidden" name="direction" value={direction} />
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted/40 p-1 text-sm" role="radiogroup" aria-label="Tipo de ajuste">
            {(["in", "out"] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={direction === d}
                onClick={() => setDirection(d)}
                className={cn("rounded-md px-3 py-1.5", direction === d ? "bg-background shadow-sm" : "text-muted-foreground")}
              >
                {d === "in" ? "Entrada" : "Salida (rotura, pérdida…)"}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Cantidad" htmlFor="quantity" error={fieldErrors.quantity}>
              <Input id="quantity" name="quantity" inputMode="decimal" autoFocus />
            </FormField>
            {direction === "in" ? (
              <FormField label="Costo unitario (opcional)" htmlFor="unit_cost" error={fieldErrors.unit_cost} hint="Actualiza el costo promedio.">
                <Input id="unit_cost" name="unit_cost" inputMode="decimal" />
              </FormField>
            ) : null}
          </div>
          <FormField label="Motivo" htmlFor="note" error={fieldErrors.note}>
            <Textarea id="note" name="note" rows={2} maxLength={300} placeholder="Conteo físico, módulo roto al instalar…" />
          </FormField>
          <SubmitButton pending={pending}>Registrar ajuste</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
