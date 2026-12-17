"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { categorySchema, paymentMethodSchema, supplierSchema, uuid } from "@/lib/validation/schemas";

// --- Categorías -------------------------------------------------------------
export async function saveCategoryAction(id: string | null, name: string, color: string | null): Promise<ActionResult> {
  try {
    const ctx = await authorize("products:manage");
    const input = categorySchema.parse({ name, color });
    const { error } = id
      ? await ctx.supabase.from("categories").update(input).eq("org_id", ctx.org.id).eq("id", uuid.parse(id))
      : await ctx.supabase.from("categories").insert({ ...input, org_id: ctx.org.id });
    if (error) throw error;
    revalidatePath("/settings/payments");
    revalidatePath("/products");
    return { ok: true, data: undefined, message: id ? "Categoría actualizada." : "Categoría creada." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("products:manage");
    // Los productos de la categoría quedan "sin categoría" (FK on delete set null).
    const { error } = await ctx.supabase.from("categories").delete().eq("org_id", ctx.org.id).eq("id", uuid.parse(id));
    if (error) throw error;
    revalidatePath("/settings/payments");
    revalidatePath("/products");
    return { ok: true, data: undefined, message: "Categoría eliminada." };
  } catch (e) {
    return fail(e);
  }
}

// --- Medios de pago -----------------------------------------------------------
export async function createPaymentMethodAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const input = paymentMethodSchema.parse(formObject(formData));
    const { count } = await ctx.supabase.from("payment_methods").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id);
    const { error } = await ctx.supabase.from("payment_methods").insert({ ...input, org_id: ctx.org.id, sort_order: (count ?? 0) + 1 });
    if (error) throw error;
    revalidatePath("/settings/payments");
    return { ok: true, data: undefined, message: "Medio de pago creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function togglePaymentMethodAction(id: string, active: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const { error } = await ctx.supabase
      .from("payment_methods")
      .update({ active: z.boolean().parse(active) })
      .eq("org_id", ctx.org.id)
      .eq("id", uuid.parse(id));
    if (error) throw error;
    revalidatePath("/settings/payments");
    return { ok: true, data: undefined, message: active ? "Medio de pago activado." : "Medio de pago desactivado." };
  } catch (e) {
    return fail(e);
  }
}

// --- Proveedores -----------------------------------------------------------------
export async function saveSupplierAction(id: string | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("suppliers:manage");
    const input = supplierSchema.parse(formObject(formData));
    if (id) {
      const { error } = await ctx.supabase.from("suppliers").update(input).eq("org_id", ctx.org.id).eq("id", uuid.parse(id));
      if (error) throw error;
      revalidatePath("/suppliers");
      return { ok: true, data: { id }, message: "Proveedor actualizado." };
    }
    const { data, error } = await ctx.supabase.from("suppliers").insert({ ...input, org_id: ctx.org.id }).select("id").single();
    if (error) throw error;
    revalidatePath("/suppliers");
    return { ok: true, data: { id: data.id }, message: "Proveedor creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function toggleSupplierAction(id: string, active: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("suppliers:manage");
    const { error } = await ctx.supabase.from("suppliers").update({ active }).eq("org_id", ctx.org.id).eq("id", uuid.parse(id));
    if (error) throw error;
    revalidatePath("/suppliers");
    return { ok: true, data: undefined, message: active ? "Proveedor reactivado." : "Proveedor desactivado." };
  } catch (e) {
    return fail(e);
  }
}
