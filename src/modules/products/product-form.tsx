"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Save } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney, formatPercent, parseAmount } from "@/lib/format";
import { UNIT_LABELS } from "@/lib/labels";
import { saveProductAction } from "@/modules/products/actions";
import type { Category, Product, Supplier } from "@/types/domain";

const fmt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n).replace(".", ","));

export function ProductForm({
  product,
  categories,
  suppliers,
  viewCost,
  canStock,
}: {
  product?: Product;
  categories: Pick<Category, "id" | "name">[];
  suppliers: Pick<Supplier, "id" | "name">[];
  viewCost: boolean;
  canStock: boolean;
}) {
  const router = useRouter();
  const isNew = !product;
  const [cost, setCost] = useState(fmt(product?.cost_price ?? null));
  const [price, setPrice] = useState(fmt(product?.sale_price ?? null));
  const [tracksExpiry, setTracksExpiry] = useState(product?.tracks_expiry ?? false);
  const save = useServerAction(saveProductAction.bind(null, product?.id ?? null), {
    onSuccess: (data) => {
      router.push(`/products/${data.id}`);
      router.refresh();
    },
  });
  const err = save.fieldErrors;

  const c = parseAmount(cost);
  const p = parseAmount(price);
  const margin = c !== null && p !== null && p > 0 ? ((p - c) / p) * 100 : null;
  const markup = c !== null && c > 0 && p !== null ? ((p - c) / c) * 100 : null;

  return (
    <form action={(fd) => void save.run(fd)} className="grid gap-6" noValidate>
      <section className="grid gap-4 sm:grid-cols-2">
        <FormField label="Nombre" htmlFor="name" error={err.name} className="sm:col-span-2">
          <Input id="name" name="name" defaultValue={product?.name} maxLength={120} required autoFocus={isNew} placeholder="Ej.: Alfajor triple chocolate" />
        </FormField>
        <FormField label="Código de barras" htmlFor="barcode" error={err.barcode} hint="Escanealo con el lector o escribilo.">
          <Input id="barcode" name="barcode" defaultValue={product?.barcode ?? ""} maxLength={64} inputMode="numeric" autoComplete="off" />
        </FormField>
        <FormField label="Código interno" htmlFor="code" error={err.code} hint={isNew ? "Si lo dejás vacío se genera solo (P-00001…)." : undefined}>
          <Input id="code" name="code" defaultValue={product?.code ?? ""} maxLength={40} autoComplete="off" />
        </FormField>
        <FormField label="Categoría" htmlFor="category_id" error={err.category_id}>
          <NativeSelect id="category_id" name="category_id" defaultValue={product?.category_id ?? ""}>
            <option value="">Sin categoría</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Marca" htmlFor="brand" error={err.brand}>
          <Input id="brand" name="brand" defaultValue={product?.brand ?? ""} maxLength={60} />
        </FormField>
        <FormField label="Proveedor habitual" htmlFor="supplier_id" error={err.supplier_id}>
          <NativeSelect id="supplier_id" name="supplier_id" defaultValue={product?.supplier_id ?? ""}>
            <option value="">Sin proveedor</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <FormField label="Se vende por" htmlFor="unit" error={err.unit}>
          <NativeSelect id="unit" name="unit" defaultValue={product?.unit ?? "unit"}>
            {Object.entries(UNIT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      </section>

      <section className="grid gap-4 rounded-xl border border-border p-4 sm:grid-cols-3">
        {viewCost ? (
          <FormField label="Costo" htmlFor="cost_price" error={err.cost_price} hint="Lo que te cuesta a vos, por unidad.">
            <Input id="cost_price" name="cost_price" value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="0,00" />
          </FormField>
        ) : (
          <input type="hidden" name="cost_price" value="0" />
        )}
        <FormField label="Precio de venta" htmlFor="sale_price" error={err.sale_price}>
          <Input id="sale_price" name="sale_price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="0,00" required />
        </FormField>
        {viewCost ? (
          <div className="grid content-start gap-1.5">
            <span className="text-sm font-medium">Margen</span>
            <p className={`flex h-9 items-center text-lg font-semibold tabular ${margin !== null && margin > 0 ? "text-success" : margin !== null && margin < 0 ? "text-destructive" : ""}`}>
              {margin === null ? "—" : formatPercent(margin)}
            </p>
            <p className="text-xs text-muted-foreground">
              {c !== null && p !== null ? `Ganás ${formatMoney(p - c)} por unidad` : "Sobre el precio de venta"}
              {markup !== null ? ` · recargo ${formatPercent(markup)}` : ""}
            </p>
          </div>
        ) : null}
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <FormField label="Stock mínimo" htmlFor="min_stock" error={err.min_stock} hint="Te avisamos cuando quede igual o menos.">
          <Input id="min_stock" name="min_stock" defaultValue={fmt(product?.min_stock ?? 0)} inputMode="decimal" />
        </FormField>
        {isNew && canStock ? (
          <>
            <FormField label="Stock inicial" htmlFor="initial_stock" error={err.initial_stock} hint="Se registra como ingreso en el historial.">
              <Input id="initial_stock" name="initial_stock" inputMode="decimal" placeholder="0" />
            </FormField>
            {tracksExpiry ? (
              <FormField label="Vence el" htmlFor="expires_on" error={err.expires_on} hint="Del stock inicial (opcional).">
                <Input id="expires_on" name="expires_on" type="date" />
              </FormField>
            ) : null}
          </>
        ) : null}
      </section>

      <section className="grid gap-4 sm:grid-cols-2">
        <FormField label="Descripción" htmlFor="description" error={err.description}>
          <Textarea id="description" name="description" defaultValue={product?.description ?? ""} maxLength={1000} rows={3} />
        </FormField>
        <FormField label="Imagen (opcional)" htmlFor="image_url" error={err.image_url} hint="Dirección https:// de una imagen del producto.">
          <Input id="image_url" name="image_url" type="url" defaultValue={product?.image_url ?? ""} placeholder="https://…" />
        </FormField>
      </section>

      <section className="flex flex-wrap gap-x-6 gap-y-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="tracks_expiry" checked={tracksExpiry} onChange={(e) => setTracksExpiry(e.target.checked)} className="size-4 accent-[var(--primary)]" />
          Controlar vencimientos por lote
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="active" defaultChecked={product?.active ?? true} className="size-4 accent-[var(--primary)]" />
          Activo (se puede vender)
        </label>
      </section>

      <div className="flex justify-end">
        <SubmitButton pending={save.pending}>
          <Save /> {isNew ? "Crear producto" : "Guardar cambios"}
        </SubmitButton>
      </div>
    </form>
  );
}
