"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { createProductAction, updateProductAction } from "./actions";

export interface ProductValues {
  id: string;
  name: string;
  sku: string | null;
  category_id: string | null;
  supplier_id: string | null;
  compatible_brand: string | null;
  compatible_model: string | null;
  sale_price: number;
  min_stock: number;
  location: string | null;
  is_active: boolean;
}

const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

export function ProductForm({
  product,
  categories,
  suppliers,
}: {
  product?: ProductValues;
  categories: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const editing = Boolean(product);
  const { run, pending, fieldErrors } = useServerAction(editing ? updateProductAction.bind(null, product!.id) : createProductAction);
  return (
    <form
      noValidate
      className="grid gap-4 sm:grid-cols-2"
      action={async (fd) => {
        const r = await run(fd);
        if (!r.ok) return;
        if (editing) router.refresh();
        else router.push(`/inventory/${(r.data as { id: string }).id}`);
      }}
    >
      <FormField label="Nombre" htmlFor="name" error={fieldErrors.name} className="sm:col-span-2">
        <Input id="name" name="name" defaultValue={product?.name} required maxLength={160} placeholder="Módulo Samsung A52 con marco" />
      </FormField>
      <FormField label="SKU / código (opcional)" htmlFor="sku" error={fieldErrors.sku}>
        <Input id="sku" name="sku" defaultValue={product?.sku ?? ""} maxLength={40} autoComplete="off" />
      </FormField>
      <FormField label="Categoría" htmlFor="category_id" error={fieldErrors.category_id}>
        <NativeSelect id="category_id" name="category_id" defaultValue={product?.category_id ?? ""}>
          <option value="">Sin categoría</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Marca compatible" htmlFor="compatible_brand" error={fieldErrors.compatible_brand}>
        <Input id="compatible_brand" name="compatible_brand" defaultValue={product?.compatible_brand ?? ""} maxLength={60} />
      </FormField>
      <FormField label="Modelos compatibles" htmlFor="compatible_model" error={fieldErrors.compatible_model}>
        <Input id="compatible_model" name="compatible_model" defaultValue={product?.compatible_model ?? ""} maxLength={120} placeholder="A52, A52s" />
      </FormField>
      <FormField label="Proveedor" htmlFor="supplier_id" error={fieldErrors.supplier_id}>
        <NativeSelect id="supplier_id" name="supplier_id" defaultValue={product?.supplier_id ?? ""}>
          <option value="">Sin proveedor</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Ubicación" htmlFor="location" error={fieldErrors.location} hint="Cajón, estante…">
        <Input id="location" name="location" defaultValue={product?.location ?? ""} maxLength={60} />
      </FormField>
      <FormField label="Precio de venta" htmlFor="sale_price" error={fieldErrors.sale_price}>
        <Input id="sale_price" name="sale_price" inputMode="decimal" defaultValue={num(product?.sale_price)} />
      </FormField>
      <FormField label="Stock mínimo (alerta)" htmlFor="min_stock" error={fieldErrors.min_stock} hint="0 = sin alerta">
        <Input id="min_stock" name="min_stock" inputMode="decimal" defaultValue={num(product?.min_stock ?? 0)} />
      </FormField>
      {editing ? (
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="hidden" name="is_active_present" value="1" />
          <input type="checkbox" name="is_active" defaultChecked={product!.is_active} className="size-4 accent-[var(--primary)]" />
          Activo (los inactivos no aparecen al agregar repuestos)
        </label>
      ) : (
        <>
          <FormField label="Stock inicial" htmlFor="stock" error={fieldErrors.stock}>
            <Input id="stock" name="stock" inputMode="decimal" defaultValue="0" />
          </FormField>
          <FormField label="Costo de compra (c/u)" htmlFor="purchase_price" error={fieldErrors.purchase_price} hint="Se usa para el costo promedio y la ganancia.">
            <Input id="purchase_price" name="purchase_price" inputMode="decimal" />
          </FormField>
        </>
      )}
      <div className="sm:col-span-2">
        <SubmitButton pending={pending}>{editing ? "Guardar cambios" : "Crear producto"}</SubmitButton>
      </div>
    </form>
  );
}
