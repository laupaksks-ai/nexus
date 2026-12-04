"use client";

import { useMemo, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatPercent } from "@/lib/format";
import { createProductAction, updateProductAction } from "@/modules/inventory/actions";
import type { Category, Product } from "@/types/domain";

export function ProductFormDialog({ trigger, product, categories, autoOpenParam }: { trigger: ReactNode; product?: Product; categories: Category[]; autoOpenParam?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const wantOpen = Boolean(autoOpenParam) && params.get("new") === "1";
  const [open, setOpen] = useState(wantOpen);
  // Open when navigated to ?new=1 (adjust state during render, no effect).
  const [prevWantOpen, setPrevWantOpen] = useState(wantOpen);
  if (wantOpen !== prevWantOpen) {
    setPrevWantOpen(wantOpen);
    if (wantOpen) setOpen(true);
  }
  const [cost, setCost] = useState(String(product?.unit_cost ?? ""));
  const [price, setPrice] = useState(String(product?.sale_price ?? ""));
  const close = (v: boolean) => {
    setOpen(v);
    if (!v && params.get("new")) router.replace(pathname);
  };
  const action = product ? updateProductAction.bind(null, product.id) : createProductAction;
  const { run, pending, fieldErrors } = useServerAction(action as (fd: FormData) => ReturnType<typeof updateProductAction>, { onSuccess: () => close(false) });
  const margin = useMemo(() => {
    const c = Number(cost);
    const p = Number(price);
    return p > 0 && Number.isFinite(c) ? (p - c) / p : null;
  }, [cost, price]);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{product ? "Editar producto" : "Nuevo producto"}</DialogTitle>
          <DialogDescription>
            {product ? "Para cambiar el stock registrá un movimiento de inventario." : "El stock inicial queda registrado como primer movimiento del producto."}
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <FormField label="Nombre" htmlFor="name" error={fieldErrors.name}>
              <Input id="name" name="name" required maxLength={120} defaultValue={product?.name} autoFocus />
            </FormField>
            <FormField label="SKU / código" htmlFor="sku" error={fieldErrors.sku}>
              <Input id="sku" name="sku" maxLength={40} defaultValue={product?.sku ?? ""} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Categoría" htmlFor="category_id">
              <NativeSelect id="category_id" name="category_id" defaultValue={product?.category_id ?? ""}>
                <option value="">Sin categoría</option>
                {categories
                  .filter((c) => c.kind === "product")
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </NativeSelect>
            </FormField>
            <FormField label="Unidad" htmlFor="unit" error={fieldErrors.unit}>
              <Input id="unit" name="unit" maxLength={20} defaultValue={product?.unit ?? "unidad"} />
            </FormField>
            <FormField label="Costo de compra" htmlFor="unit_cost" error={fieldErrors.unit_cost}>
              <Input id="unit_cost" name="unit_cost" type="number" step="0.01" min="0" required value={cost} onChange={(e) => setCost(e.target.value)} />
            </FormField>
            <FormField
              label="Precio de venta"
              htmlFor="sale_price"
              error={fieldErrors.sale_price}
              hint={margin !== null ? `Margen: ${formatPercent(margin)}${margin < 0 ? " — vendés por debajo del costo" : ""}` : undefined}
            >
              <Input id="sale_price" name="sale_price" type="number" step="0.01" min="0" required value={price} onChange={(e) => setPrice(e.target.value)} />
            </FormField>
            {!product ? (
              <FormField label="Stock inicial" htmlFor="initial_stock" error={fieldErrors.initial_stock}>
                <Input id="initial_stock" name="initial_stock" type="number" step="any" min="0" defaultValue={0} />
              </FormField>
            ) : null}
            <FormField label="Stock mínimo (alerta)" htmlFor="min_stock" error={fieldErrors.min_stock}>
              <Input id="min_stock" name="min_stock" type="number" step="any" min="0" defaultValue={product?.min_stock ?? 0} />
            </FormField>
          </div>
          <FormField label="Descripción" htmlFor="description" error={fieldErrors.description}>
            <Textarea id="description" name="description" maxLength={1000} defaultValue={product?.description ?? ""} className="min-h-16" />
          </FormField>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" name="active" defaultChecked={product?.active ?? true} className="size-4 accent-[var(--primary)]" />
            Producto activo (disponible para vender)
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>{product ? "Guardar" : "Crear producto"}</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
