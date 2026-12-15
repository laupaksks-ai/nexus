"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { zonedDateToIso } from "@/lib/dates";
import { AppError, fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { uuid } from "@/lib/validation/schemas";
import { closeCashSchema, expenseSchema, methodSchema, openCashSchema, purchaseSchema, saleSchema, voidSchema } from "./schema";

function revalidateFinance() {
  for (const p of ["/finance", "/finance/cash", "/finance/payments", "/finance/expenses", "/finance/sales", "/dashboard"]) revalidatePath(p);
}

/** Los formularios con filas dinámicas envían los ítems como JSON en el campo "items". */
function withItems(fd: FormData) {
  const obj: Record<string, unknown> = formObject(fd);
  try {
    obj.items = JSON.parse(String(fd.get("items") ?? "[]"));
  } catch {
    throw new AppError("Los ítems no son válidos. Recargá la página e intentá de nuevo.");
  }
  return obj;
}

// ── Caja ────────────────────────────────────────────────────────────────────

export async function openCashAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("cash:operate");
    const { opening_amount } = openCashSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("open_cash_register", { p_tenant: ctx.tenant.id, p_opening_amount: opening_amount });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, data: undefined, message: "Caja abierta." };
  } catch (e) {
    return fail(e);
  }
}

export async function closeCashAction(registerId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("cash:operate");
    const { counted_amount, notes } = closeCashSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("close_cash_register", { p_register: uuid.parse(registerId), p_counted: counted_amount, p_notes: notes });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, data: undefined, message: "Caja cerrada." };
  } catch (e) {
    return fail(e);
  }
}

// ── Gastos ──────────────────────────────────────────────────────────────────

export async function createExpenseAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("expenses:write");
    const { spent_on, ...input } = expenseSchema.parse(formObject(formData));
    // Fecha de hoy: hora actual (queda en la caja abierta). Fecha anterior: mediodía de ese día en la zona del negocio.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.tenant.timezone }).format(new Date());
    const spent_at = spent_on === today ? new Date().toISOString() : zonedDateToIso(spent_on, ctx.tenant.timezone, 12);
    const { error } = await ctx.supabase.from("expenses").insert({ ...input, spent_at, tenant_id: ctx.tenant.id });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, data: undefined, message: "Gasto registrado." };
  } catch (e) {
    return fail(e);
  }
}

export async function voidExpenseAction(expenseId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("expenses:write");
    const { reason } = voidSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("void_expense", { p_expense: uuid.parse(expenseId), p_reason: reason });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, data: undefined, message: "Gasto anulado." };
  } catch (e) {
    return fail(e);
  }
}

// ── Ventas ──────────────────────────────────────────────────────────────────

export async function createSaleAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("payments:register");
    const input = saleSchema.parse(withItems(formData));
    const { data, error } = await ctx.supabase.rpc("create_sale", {
      p_tenant: ctx.tenant.id,
      p_customer: input.customer_id,
      p_items: input.items,
      p_method: input.method_id,
      p_notes: input.notes,
      p_idempotency_key: input.idempotency_key,
    });
    if (error) throw error;
    revalidateFinance();
    revalidatePath("/inventory");
    return { ok: true, data: { id: data }, message: "Venta registrada." };
  } catch (e) {
    return fail(e);
  }
}

export async function voidSaleAction(saleId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("payments:void");
    const id = uuid.parse(saleId);
    const { reason } = voidSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("void_sale", { p_sale: id, p_reason: reason });
    if (error) throw error;
    revalidateFinance();
    revalidatePath(`/finance/sales/${id}`);
    revalidatePath("/inventory");
    return { ok: true, data: undefined, message: "Venta anulada. El stock volvió al inventario." };
  } catch (e) {
    return fail(e);
  }
}

// ── Compras ─────────────────────────────────────────────────────────────────

export async function registerPurchaseAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("inventory:write");
    const input = purchaseSchema.parse(withItems(formData));
    const { data, error } = await ctx.supabase.rpc("register_purchase", {
      p_tenant: ctx.tenant.id,
      p_supplier: input.supplier_id,
      p_items: input.items,
      p_purchased_at: input.purchased_at,
      p_invoice_ref: input.invoice_ref,
      p_notes: input.notes,
      p_paid_method: input.paid_method_id,
    });
    if (error) throw error;
    revalidatePath("/inventory");
    revalidatePath("/inventory/purchases");
    revalidateFinance();
    return { ok: true, data: { id: data }, message: "Compra registrada. El stock ya está actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function voidPurchaseAction(purchaseId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("inventory:write");
    const id = uuid.parse(purchaseId);
    const { reason } = voidSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("void_purchase", { p_purchase: id, p_reason: reason });
    if (error) throw error;
    revalidatePath("/inventory");
    revalidatePath("/inventory/purchases");
    revalidatePath(`/inventory/purchases/${id}`);
    revalidateFinance();
    return { ok: true, data: undefined, message: "Compra anulada." };
  } catch (e) {
    return fail(e);
  }
}

// ── Medios de pago ──────────────────────────────────────────────────────────

export async function createMethodAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const input = methodSchema.parse(formObject(formData));
    const { count } = await ctx.supabase.from("payment_methods").select("id", { count: "exact", head: true }).eq("tenant_id", ctx.tenant.id);
    const { error } = await ctx.supabase.from("payment_methods").insert({ ...input, tenant_id: ctx.tenant.id, sort_order: (count ?? 0) + 1 });
    if (error) throw error;
    revalidatePath("/settings/payment-methods");
    return { ok: true, data: undefined, message: "Medio de pago agregado." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateMethodAction(methodId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const { name } = methodSchema.pick({ name: true }).parse(formObject(formData));
    const { error, count } = await ctx.supabase.from("payment_methods").update({ name }, { count: "exact" }).eq("id", uuid.parse(methodId)).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) throw new AppError("El medio de pago no existe.");
    revalidatePath("/settings/payment-methods");
    return { ok: true, data: undefined, message: "Nombre actualizado." };
  } catch (e) {
    return fail(e);
  }
}

/** Los medios de pago no se borran (tienen pagos asociados): se desactivan. */
export async function setMethodActiveAction(methodId: string, active: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const id = uuid.parse(methodId);
    if (!active) {
      const { count } = await ctx.supabase.from("payment_methods").select("id", { count: "exact", head: true }).eq("tenant_id", ctx.tenant.id).eq("is_active", true).neq("id", id);
      if (!count) throw new AppError("Tiene que quedar al menos un medio de pago activo.");
    }
    const { error, count } = await ctx.supabase.from("payment_methods").update({ is_active: z.boolean().parse(active) }, { count: "exact" }).eq("id", id).eq("tenant_id", ctx.tenant.id);
    if (error) throw error;
    if (!count) throw new AppError("El medio de pago no existe.");
    revalidatePath("/settings/payment-methods");
    return { ok: true, data: undefined, message: active ? "Medio de pago activado." : "Medio de pago desactivado." };
  } catch (e) {
    return fail(e);
  }
}
