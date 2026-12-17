"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { cancelSaleSchema, optionalUuid, saleInputSchema, type SaleInput } from "@/lib/validation/schemas";

export interface SaleResult {
  id: string;
  number: number;
  total: number;
  change: number;
  duplicate: boolean;
}

function revalidateSales(id?: string) {
  for (const p of ["/pos", "/sales", "/dashboard", "/cash", "/products", "/inventory", "/finance", "/customers"]) revalidatePath(p);
  if (id) revalidatePath(`/sales/${id}`);
}

/**
 * Confirma una venta. La base valida precios (los toma de la base, no del
 * navegador), stock, permisos de descuento, medios de pago y fiado, y registra
 * venta + stock + caja + finanzas en una sola transacción. Reintentar con el
 * mismo client_uuid nunca duplica la venta.
 */
export async function createSaleAction(input: SaleInput, sessionId: string | null): Promise<ActionResult<SaleResult>> {
  try {
    const ctx = await authorize("pos:sell");
    const sale = saleInputSchema.parse(input);
    const { data, error } = await ctx.supabase.rpc("create_sale", {
      p_org: ctx.org.id,
      p_client_uuid: sale.client_uuid,
      p_items: sale.items,
      p_payments: sale.payments,
      p_discount: sale.discount,
      p_customer: sale.customer_id,
      p_notes: sale.notes,
      p_session: optionalUuid.parse(sessionId),
    });
    if (error) throw error;
    const r = data as SaleResult;
    const result = { id: r.id, number: Number(r.number), total: Number(r.total), change: Number(r.change), duplicate: Boolean(r.duplicate) };
    revalidateSales(result.id);
    return { ok: true, data: result };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelSaleAction(saleId: string, reason: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("sales:cancel");
    const input = cancelSaleSchema.parse({ sale_id: saleId, reason });
    const { error } = await ctx.supabase.rpc("cancel_sale", { p_org: ctx.org.id, p_sale: input.sale_id, p_reason: input.reason });
    if (error) throw error;
    revalidateSales(input.sale_id);
    return { ok: true, data: undefined, message: "Venta anulada: se repuso el stock y se revirtieron caja y finanzas." };
  } catch (e) {
    return fail(e);
  }
}
