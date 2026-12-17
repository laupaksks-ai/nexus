"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { formatNumber } from "@/lib/format";
import { optionalUuid, stockAdjustmentSchema } from "@/lib/validation/schemas";

/**
 * Registra un movimiento manual de inventario (ingreso, pérdida, rotura,
 * vencido, devolución, ajuste o conteo). Toda la lógica —permisos, lotes FEFO,
 * stock negativo, auditoría— la resuelve la base en una transacción.
 */
export async function adjustStockAction(formData: FormData): Promise<ActionResult<{ stock: number }>> {
  try {
    const ctx = await authorize("inventory:adjust");
    const raw = formObject(formData);
    const input = stockAdjustmentSchema.parse(raw);
    const lotId = optionalUuid.parse(raw.lot_id ?? "");
    const { data, error } = await ctx.supabase.rpc("adjust_stock", {
      p_org: ctx.org.id,
      p_product: input.product_id,
      p_type: input.type,
      p_quantity: input.quantity,
      p_reason: input.reason,
      p_unit_cost: input.unit_cost,
      p_lot_code: input.lot_code,
      p_expires_on: input.expires_on,
      p_lot_id: lotId,
    });
    if (error) throw error;
    const stock = Number(data);
    revalidatePath("/inventory");
    revalidatePath("/products");
    revalidatePath(`/products/${input.product_id}`);
    revalidatePath("/dashboard");
    return { ok: true, data: { stock }, message: `Movimiento registrado. Stock actual: ${formatNumber(stock, 3)}.` };
  } catch (e) {
    return fail(e);
  }
}
