"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { formatMoney } from "@/lib/format";
import { financeCategorySchema, financeMovementSchema, uuid, voidFinanceSchema } from "@/lib/validation/schemas";

function revalidateFinance() {
  for (const p of ["/finance", "/dashboard", "/cash", "/statistics"]) revalidatePath(p);
}

/** Ingreso o egreso cargado a mano (alquiler, servicios, sueldos…). La base valida todo y lo audita. */
export async function createFinanceMovementAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("finance:manage");
    const input = financeMovementSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("record_finance_movement", {
      p_org: ctx.org.id,
      p_kind: input.kind,
      p_category: input.category_id,
      p_amount: input.amount,
      p_method: input.method_id,
      p_occurred_on: input.occurred_on,
      p_description: input.description,
      p_from_cash: input.from_cash,
      p_session: input.from_cash ? input.session_id : null,
    });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, data: undefined, message: `${input.kind === "income" ? "Ingreso" : "Egreso"} de ${formatMoney(input.amount)} registrado.` };
  } catch (e) {
    return fail(e);
  }
}

/** Anula un movimiento manual o de caja con un contraasiento (el original no se borra). */
export async function voidFinanceMovementAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("finance:manage");
    const input = voidFinanceSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("void_finance_movement", { p_org: ctx.org.id, p_id: input.id, p_reason: input.reason });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, data: undefined, message: "Movimiento anulado." };
  } catch (e) {
    return fail(e);
  }
}

export async function createFinanceCategoryAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("finance:manage");
    const input = financeCategorySchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("finance_categories").insert({ org_id: ctx.org.id, kind: input.kind, name: input.name });
    if (error) throw error;
    revalidateFinance();
    return { ok: true, data: undefined, message: "Categoría creada." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteFinanceCategoryAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("finance:manage");
    // Las categorías del sistema no se borran (RLS); las usadas tampoco (clave foránea).
    const { error, count } = await ctx.supabase.from("finance_categories").delete({ count: "exact" }).eq("org_id", ctx.org.id).eq("id", uuid.parse(id));
    if (error) throw error;
    if (!count) return { ok: false, error: "Esta categoría no se puede eliminar." };
    revalidateFinance();
    return { ok: true, data: undefined, message: "Categoría eliminada." };
  } catch (e) {
    return fail(e);
  }
}
