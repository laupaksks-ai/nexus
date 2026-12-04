"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { movementSchema, productSchema } from "@/lib/validation/schemas";
import { todayISO } from "@/lib/utils";

function parseProduct(fd: FormData) {
  return productSchema.parse({
    name: fd.get("name"),
    sku: fd.get("sku"),
    description: fd.get("description"),
    category_id: fd.get("category_id"),
    unit: fd.get("unit") || "unidad",
    unit_cost: fd.get("unit_cost"),
    sale_price: fd.get("sale_price"),
    min_stock: fd.get("min_stock") || 0,
    initial_stock: fd.get("initial_stock") || 0,
    active: fd.get("active") ?? "false",
  });
}

function revalidate(id?: string) {
  revalidatePath("/inventory");
  if (id) revalidatePath(`/inventory/${id}`);
  revalidatePath("/dashboard");
}

export async function createProductAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("products:manage");
    const { initial_stock, ...input } = parseProduct(fd);
    // Initial stock is recorded as an "initial" ledger movement by a DB trigger.
    const { data, error } = await ctx.supabase
      .from("products")
      .insert({ ...input, stock: initial_stock, org_id: ctx.org.id, created_by: ctx.user.id })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Ya existe un producto con ese SKU.", fieldErrors: { sku: ["Duplicado."] } };
      throw error;
    }
    revalidate();
    return { ok: true, data: { id: data.id }, message: "Producto creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateProductAction(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("products:manage");
    const { initial_stock: _ignored, ...input } = parseProduct(fd);
    const { error, count } = await ctx.supabase.from("products").update(input, { count: "exact" }).eq("id", z.uuid().parse(id)).eq("org_id", ctx.org.id);
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Ya existe un producto con ese SKU.", fieldErrors: { sku: ["Duplicado."] } };
      throw error;
    }
    if (!count) return { ok: false, error: "Producto no encontrado." };
    revalidate(id);
    return { ok: true, data: undefined, message: "Producto actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteProductAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("products:manage");
    const { error, count } = await ctx.supabase.from("products").delete({ count: "exact" }).eq("id", z.uuid().parse(id)).eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "Producto no encontrado." };
    revalidate();
    return { ok: true, data: undefined, message: "Producto eliminado. Las ventas históricas conservan su descripción." };
  } catch (e) {
    return fail(e);
  }
}

export async function registerMovementAction(fd: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:move");
    const input = movementSchema.parse({
      product_id: fd.get("product_id"),
      type: fd.get("type"),
      quantity: fd.get("quantity"),
      unit_cost: fd.get("unit_cost"),
      reason: fd.get("reason"),
      register_expense: fd.get("register_expense") ?? "",
    });
    const { register_expense, ...movement } = input;
    const { error } = await ctx.supabase.from("inventory_movements").insert({ ...movement, org_id: ctx.org.id, created_by: ctx.user.id });
    if (error) throw error;

    let message = "Movimiento registrado. El stock se actualizó.";
    if (movement.type === "purchase" && register_expense && movement.unit_cost) {
      const [{ data: product }, { data: category }] = await Promise.all([
        ctx.supabase.from("products").select("name").eq("id", movement.product_id).eq("org_id", ctx.org.id).single(),
        ctx.supabase.from("categories").select("id").eq("org_id", ctx.org.id).eq("kind", "expense").eq("is_system", true).limit(1).maybeSingle(),
      ]);
      const { error: txError } = await ctx.supabase.from("transactions").insert({
        org_id: ctx.org.id,
        type: "expense",
        amount: Math.round(movement.quantity * movement.unit_cost * 100) / 100,
        occurred_on: todayISO(),
        category_id: category?.id ?? null,
        description: `Compra: ${movement.quantity} × ${product?.name ?? "producto"}`,
        created_by: ctx.user.id,
      });
      message = txError
        ? "Stock actualizado, pero no se pudo registrar el gasto. Cargalo manualmente en Finanzas."
        : "Compra registrada: stock actualizado y gasto cargado en Finanzas.";
      revalidatePath("/finance");
    }
    revalidate(movement.product_id);
    return { ok: true, data: undefined, message };
  } catch (e) {
    return fail(e);
  }
}
