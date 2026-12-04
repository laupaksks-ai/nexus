"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { categorySchema, transactionSchema } from "@/lib/validation/schemas";

function parseTx(fd: FormData) {
  return transactionSchema.parse({
    type: fd.get("type"),
    amount: fd.get("amount"),
    occurred_on: fd.get("occurred_on"),
    category_id: fd.get("category_id"),
    description: fd.get("description"),
    payment_method: fd.get("payment_method"),
    customer_id: fd.get("customer_id"),
  });
}

function revalidate() {
  revalidatePath("/finance");
  revalidatePath("/dashboard");
}

export async function createTransactionAction(fd: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("transactions:create");
    const input = parseTx(fd);
    const { error } = await ctx.supabase.from("transactions").insert({ ...input, org_id: ctx.org.id, created_by: ctx.user.id });
    if (error) throw error;
    revalidate();
    return { ok: true, data: undefined, message: input.type === "income" ? "Ingreso registrado." : "Gasto registrado." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateTransactionAction(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("transactions:manage");
    const input = parseTx(fd);
    const { error, count } = await ctx.supabase
      .from("transactions")
      .update(input, { count: "exact" })
      .eq("id", z.uuid().parse(id))
      .eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "El movimiento no existe o no se puede editar." };
    revalidate();
    return { ok: true, data: undefined, message: "Movimiento actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTransactionAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("transactions:manage");
    const { error, count } = await ctx.supabase
      .from("transactions")
      .delete({ count: "exact" })
      .eq("id", z.uuid().parse(id))
      .eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "El movimiento no existe o no se puede eliminar." };
    revalidate();
    return { ok: true, data: undefined, message: "Movimiento eliminado." };
  } catch (e) {
    return fail(e);
  }
}

export async function createCategoryAction(fd: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("categories:manage");
    const input = categorySchema.parse({ name: fd.get("name"), kind: fd.get("kind"), color: fd.get("color") });
    const { error } = await ctx.supabase.from("categories").insert({ ...input, org_id: ctx.org.id });
    if (error) {
      if (error.code === "23505") return { ok: false, error: "Ya existe una categoría con ese nombre." };
      throw error;
    }
    revalidatePath("/finance");
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Categoría creada." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCategoryAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("categories:manage");
    const { error, count } = await ctx.supabase
      .from("categories")
      .delete({ count: "exact" })
      .eq("id", z.uuid().parse(id))
      .eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "Las categorías del sistema no se pueden eliminar." };
    revalidatePath("/finance");
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Categoría eliminada. Los movimientos quedaron sin categoría." };
  } catch (e) {
    return fail(e);
  }
}
