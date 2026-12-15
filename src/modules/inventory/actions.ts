"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize, authorizeRead } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { searchTerm } from "@/lib/utils";
import { uuid } from "@/lib/validation/schemas";
import { adjustSchema, nameSchema, newProductSchema, productSchema, supplierSchema } from "./schema";

function withActive(fd: FormData) {
  const obj = formObject(fd);
  // El checkbox "activo" solo existe en edición; en el alta el producto nace activo.
  if (!("is_active_present" in obj)) obj.is_active = "on";
  delete obj.is_active_present;
  return obj;
}

export async function createProductAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("inventory:write");
    const input = newProductSchema.parse(withActive(formData));
    const { data, error } = await ctx.supabase
      .from("products")
      .insert({ ...input, tenant_id: ctx.tenant.id })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath("/inventory");
    return { ok: true, data: { id: data.id }, message: "Producto creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateProductAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:write");
    const productId = uuid.parse(id);
    const input = productSchema.parse(withActive(formData));
    const { error, count } = await ctx.supabase.from("products").update(input, { count: "exact" }).eq("id", productId).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "El producto no existe o no tenés acceso." };
    revalidatePath("/inventory");
    revalidatePath(`/inventory/${productId}`);
    return { ok: true, data: undefined, message: "Producto actualizado." };
  } catch (e) {
    return fail(e);
  }
}

/** Ajuste manual con motivo obligatorio (conteo, rotura, pérdida, ingreso sin factura). */
export async function adjustStockAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:adjust");
    const productId = uuid.parse(id);
    const input = adjustSchema.parse(formObject(formData));
    const quantity = input.direction === "in" ? input.quantity : -input.quantity;
    const { error } = await ctx.supabase.rpc("adjust_stock", {
      p_product: productId,
      p_quantity: quantity,
      p_note: input.note,
      p_unit_cost: input.direction === "in" ? input.unit_cost : null,
    });
    if (error) throw error;
    revalidatePath("/inventory");
    revalidatePath(`/inventory/${productId}`);
    return { ok: true, data: undefined, message: "Stock ajustado." };
  } catch (e) {
    return fail(e);
  }
}

// ── Categorías y proveedores ────────────────────────────────────────────────

export async function saveCategoryAction(id: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:write");
    const input = nameSchema.parse(formObject(formData));
    const { error } = id
      ? await ctx.supabase.from("categories").update(input).eq("id", uuid.parse(id)).eq("tenant_id", ctx.tenant.id)
      : await ctx.supabase.from("categories").insert({ ...input, tenant_id: ctx.tenant.id });
    if (error) throw error;
    revalidatePath("/inventory/settings");
    return { ok: true, data: undefined, message: id ? "Categoría actualizada." : "Categoría creada." };
  } catch (e) {
    return fail(e);
  }
}

/** Los productos de la categoría quedan sin categoría (no se borran). */
export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:write");
    const { error, count } = await ctx.supabase.from("categories").delete({ count: "exact" }).eq("id", uuid.parse(id)).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "La categoría no existe o no tenés acceso." };
    revalidatePath("/inventory/settings");
    return { ok: true, data: undefined, message: "Categoría eliminada." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveSupplierAction(id: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:write");
    const input = supplierSchema.parse(formObject(formData));
    const { error } = id
      ? await ctx.supabase.from("suppliers").update(input).eq("id", uuid.parse(id)).eq("tenant_id", ctx.tenant.id)
      : await ctx.supabase.from("suppliers").insert({ ...input, tenant_id: ctx.tenant.id });
    if (error) throw error;
    revalidatePath("/inventory/settings");
    return { ok: true, data: undefined, message: id ? "Proveedor actualizado." : "Proveedor creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function setSupplierArchivedAction(id: string, archived: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:write");
    const { error } = await ctx.supabase
      .from("suppliers")
      .update({ archived_at: archived ? new Date().toISOString() : null })
      .eq("id", uuid.parse(id))
      .eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    revalidatePath("/inventory/settings");
    return { ok: true, data: undefined, message: archived ? "Proveedor archivado." : "Proveedor restaurado." };
  } catch (e) {
    return fail(e);
  }
}

// ── Búsqueda ─────────────────────────────────────────────────────────────────

export interface ProductOption {
  id: string;
  name: string;
  sku: string | null;
  stock: number;
  sale_price: number;
  compatible: string | null;
  /** Último costo de compra (para precargar compras). */
  purchase_price: number;
}

/** Productos activos por nombre, SKU o modelo compatible (repuestos, ventas y compras). */
export async function searchProductOptionsAction(query: string): Promise<ActionResult<ProductOption[]>> {
  try {
    const ctx = await authorizeRead("inventory:read");
    const q = z.string().trim().max(80).parse(query ?? "");
    let req = ctx.supabase
      .from("products")
      .select("id, name, sku, stock, sale_price, purchase_price, compatible_brand, compatible_model")
      .eq("tenant_id", ctx.tenant.id)
      .eq("is_active", true)
      .order("name")
      .limit(10);
    const term = searchTerm(q);
    if (term) req = req.like("search", `%${term}%`);
    const { data, error } = await req;
    if (error) throw error;
    return {
      ok: true,
      data: (data ?? []).map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        stock: p.stock,
        sale_price: p.sale_price,
        purchase_price: p.purchase_price,
        compatible: [p.compatible_brand, p.compatible_model].filter(Boolean).join(" ") || null,
      })),
    };
  } catch (e) {
    return fail(e);
  }
}
