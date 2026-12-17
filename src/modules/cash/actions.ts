"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { formatMoney } from "@/lib/format";
import { cashMovementSchema, closeCashSchema, openCashSchema } from "@/lib/validation/schemas";

function revalidateCash(sessionId?: string) {
  revalidatePath("/cash");
  revalidatePath("/pos");
  revalidatePath("/dashboard");
  revalidatePath("/finance");
  if (sessionId) revalidatePath(`/cash/${sessionId}`);
}

export async function openCashAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("cash:operate");
    const input = openCashSchema.parse(formObject(formData));
    const { data, error } = await ctx.supabase.rpc("open_cash_session", {
      p_org: ctx.org.id,
      p_register: input.register_id,
      p_opening_amount: input.opening_amount,
      p_notes: input.notes,
    });
    if (error) throw error;
    revalidateCash(data as string);
    return { ok: true, data: { id: data as string }, message: `Caja abierta con ${formatMoney(input.opening_amount)} de cambio.` };
  } catch (e) {
    return fail(e);
  }
}

const MOVEMENT_MESSAGES = { income: "Ingreso registrado.", expense: "Gasto registrado.", withdrawal: "Retiro registrado.", deposit: "Refuerzo registrado." } as const;

export async function cashMovementAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("cash:operate");
    const input = cashMovementSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("register_cash_movement", {
      p_org: ctx.org.id,
      p_session: input.session_id,
      p_type: input.type,
      p_amount: input.amount,
      p_description: input.description,
      p_category: input.category_id,
    });
    if (error) throw error;
    revalidateCash(input.session_id);
    return { ok: true, data: undefined, message: MOVEMENT_MESSAGES[input.type] };
  } catch (e) {
    return fail(e);
  }
}

export async function closeCashAction(formData: FormData): Promise<ActionResult<{ difference: number }>> {
  try {
    const ctx = await authorize("cash:operate");
    const input = closeCashSchema.parse(formObject(formData));
    const { data, error } = await ctx.supabase.rpc("close_cash_session", {
      p_org: ctx.org.id,
      p_session: input.session_id,
      p_counted: input.counted,
      p_notes: input.notes,
    });
    if (error) throw error;
    const diff = Number((data as { difference: number }).difference);
    revalidateCash(input.session_id);
    return {
      ok: true,
      data: { difference: diff },
      message: diff === 0 ? "Caja cerrada sin diferencias." : `Caja cerrada con ${diff > 0 ? "sobrante" : "faltante"} de ${formatMoney(Math.abs(diff))}.`,
    };
  } catch (e) {
    return fail(e);
  }
}
