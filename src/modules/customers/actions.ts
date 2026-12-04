"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { customerNoteSchema, customerSchema } from "@/lib/validation/schemas";

function parse(fd: FormData) {
  return customerSchema.parse({
    name: fd.get("name"),
    email: fd.get("email"),
    phone: fd.get("phone"),
    company: fd.get("company"),
    tax_id: fd.get("tax_id"),
    address: fd.get("address"),
    tags: fd.get("tags") ?? "",
    status: fd.get("status") || "active",
  });
}

export async function createCustomerAction(fd: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("customers:write");
    const input = parse(fd);
    const { data, error } = await ctx.supabase
      .from("customers")
      .insert({ ...input, org_id: ctx.org.id, created_by: ctx.user.id })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath("/customers");
    return { ok: true, data: { id: data.id }, message: "Cliente creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCustomerAction(id: string, fd: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:write");
    const input = parse(fd);
    const { error, count } = await ctx.supabase.from("customers").update(input, { count: "exact" }).eq("id", z.uuid().parse(id)).eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "Cliente no encontrado." };
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    return { ok: true, data: undefined, message: "Cliente actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCustomerAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:delete");
    const { error, count } = await ctx.supabase.from("customers").delete({ count: "exact" }).eq("id", z.uuid().parse(id)).eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "Cliente no encontrado." };
    revalidatePath("/customers");
    return { ok: true, data: undefined, message: "Cliente eliminado. Sus ventas se conservan sin cliente asociado." };
  } catch (e) {
    return fail(e);
  }
}

export async function addCustomerNoteAction(fd: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:write");
    const input = customerNoteSchema.parse({ customer_id: fd.get("customer_id"), body: fd.get("body") });
    const { error } = await ctx.supabase.from("customer_notes").insert({ ...input, org_id: ctx.org.id, author_id: ctx.user.id });
    if (error) throw error;
    revalidatePath(`/customers/${input.customer_id}`);
    return { ok: true, data: undefined, message: "Nota agregada." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteCustomerNoteAction(id: string, customerId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:write");
    const { error, count } = await ctx.supabase.from("customer_notes").delete({ count: "exact" }).eq("id", z.uuid().parse(id)).eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "Solo el autor o un administrador puede eliminar la nota." };
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, data: undefined, message: "Nota eliminada." };
  } catch (e) {
    return fail(e);
  }
}
