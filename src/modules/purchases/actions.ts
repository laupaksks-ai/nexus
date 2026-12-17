"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { formatMoney } from "@/lib/format";
import { cancelPurchaseSchema, purchaseInputSchema, supplierPaymentSchema, uuid, type PurchaseInput } from "@/lib/validation/schemas";

function revalidatePurchases(id?: string) {
  for (const p of ["/purchases", "/suppliers", "/products", "/inventory", "/finance", "/cash", "/dashboard"]) revalidatePath(p);
  if (id) revalidatePath(`/purchases/${id}`);
}

/**
 * Registra una compra (recibida o como pedido) con pago inicial opcional. La
 * base valida proveedor, productos, importes y caja, y hace todo en una sola
 * transacción; reintentar con el mismo client_uuid no la duplica.
 */
export async function createPurchaseAction(input: PurchaseInput): Promise<ActionResult<{ id: string; number: number; duplicate: boolean }>> {
  try {
    const ctx = await authorize("purchases:manage");
    const p = purchaseInputSchema.parse(input);
    const { data, error } = await ctx.supabase.rpc("create_purchase", {
      p_org: ctx.org.id,
      p_client_uuid: p.client_uuid,
      p_supplier: p.supplier_id,
      p_items: p.items,
      p_receive: p.receive,
      p_update_costs: p.update_costs,
      p_invoice_number: p.invoice_number || null,
      p_invoice_date: p.invoice_date,
      p_due_date: p.due_date,
      p_notes: p.notes || null,
      p_paid_amount: p.paid_amount,
      p_method: p.method_id,
      p_from_cash: p.from_cash,
      p_session: p.session_id,
    });
    if (error) throw error;
    const r = data as { id: string; number: number; total: number; duplicate: boolean };
    revalidatePurchases(r.id);
    return {
      ok: true,
      data: { id: r.id, number: Number(r.number), duplicate: Boolean(r.duplicate) },
      message: r.duplicate ? `La compra #${r.number} ya estaba registrada.` : `Compra #${r.number} registrada por ${formatMoney(Number(r.total))}.`,
    };
  } catch (e) {
    return fail(e);
  }
}

export async function receivePurchaseAction(id: string, updateCosts: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("purchases:manage");
    const { error } = await ctx.supabase.rpc("receive_purchase", { p_org: ctx.org.id, p_purchase: uuid.parse(id), p_update_costs: Boolean(updateCosts) });
    if (error) throw error;
    revalidatePurchases(id);
    return { ok: true, data: undefined, message: "Mercadería recibida: el stock ya está actualizado." };
  } catch (e) {
    return fail(e);
  }
}

export async function paySupplierAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("purchases:manage");
    const input = supplierPaymentSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("register_supplier_payment", {
      p_org: ctx.org.id,
      p_purchase: input.purchase_id,
      p_amount: input.amount,
      p_method: input.method_id,
      p_from_cash: input.from_cash,
      p_notes: input.notes,
      p_session: input.session_id,
    });
    if (error) throw error;
    revalidatePurchases(input.purchase_id);
    return { ok: true, data: undefined, message: `Pago de ${formatMoney(input.amount)} registrado.` };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelPurchaseAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("purchases:manage");
    const input = cancelPurchaseSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("cancel_purchase", { p_org: ctx.org.id, p_purchase: input.purchase_id, p_reason: input.reason });
    if (error) throw error;
    revalidatePurchases(input.purchase_id);
    return { ok: true, data: undefined, message: "Pedido cancelado." };
  } catch (e) {
    return fail(e);
  }
}
