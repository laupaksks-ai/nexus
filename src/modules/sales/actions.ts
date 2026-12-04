"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { saleSchema, type SaleInput } from "@/lib/validation/schemas";

function revalidate() {
  for (const p of ["/sales", "/dashboard", "/finance", "/inventory", "/customers"]) revalidatePath(p);
}

/** Creates a sale atomically (items, stock movements and income) via RPC. */
export async function createSaleAction(input: SaleInput): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("sales:create");
    const sale = saleSchema.parse(input);
    const { data, error } = await ctx.supabase.rpc("create_sale", {
      p_org: ctx.org.id,
      p_items: sale.items,
      p_customer_id: sale.customer_id,
      p_sale_date: sale.sale_date,
      p_discount: sale.discount,
      p_payment_method: sale.payment_method,
      p_notes: sale.notes ?? null,
    });
    if (error) throw error;
    revalidate();
    return { ok: true, data: { id: data as string }, message: "Venta registrada. Stock e ingresos actualizados." };
  } catch (e) {
    return fail(e);
  }
}

export async function voidSaleAction(id: string, reason: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("sales:void");
    const { error } = await ctx.supabase.rpc("void_sale", {
      p_sale: z.uuid().parse(id),
      p_reason: z.string().trim().max(200).parse(reason) || null,
    });
    if (error) throw error;
    revalidate();
    return { ok: true, data: undefined, message: "Venta anulada. Se devolvió el stock y se quitó el ingreso." };
  } catch (e) {
    return fail(e);
  }
}
