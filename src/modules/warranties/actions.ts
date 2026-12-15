"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { reasonSchema, uuid } from "@/lib/validation/schemas";
import { claimResolutionSchema, claimSchema, policySchema } from "./schema";

function revalidateWarranty(id: string) {
  revalidatePath("/warranties");
  revalidatePath(`/warranties/${id}`);
  revalidatePath("/dashboard");
}

export async function openClaimAction(warrantyId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("warranties:write");
    const id = uuid.parse(warrantyId);
    const input = claimSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("warranty_claims").insert({ tenant_id: ctx.tenant.id, warranty_id: id, description: input.description });
    if (error) throw error;
    revalidateWarranty(id);
    return { ok: true, data: undefined, message: "Reclamo registrado." };
  } catch (e) {
    return fail(e);
  }
}

export async function resolveClaimAction(warrantyId: string, claimId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("warranties:write");
    const id = uuid.parse(warrantyId);
    const input = claimResolutionSchema.parse(formObject(formData));
    if (input.new_repair_order_id) {
      const { data: o } = await ctx.supabase.from("repair_orders").select("id").eq("id", input.new_repair_order_id).eq("tenant_id", ctx.tenant.id).maybeSingle();
      if (!o) return { ok: false, error: "La orden elegida no es válida.", fieldErrors: { new_repair_order_id: ["No válida."] } };
    }
    const { error, count } = await ctx.supabase
      .from("warranty_claims")
      .update(input, { count: "exact" })
      .eq("id", uuid.parse(claimId))
      .eq("warranty_id", id)
      .eq("tenant_id", ctx.tenant.id)
      .eq("status", "open");
    if (error) throw error;
    if (!count) return { ok: false, error: "El reclamo no existe o ya fue cerrado." };
    revalidateWarranty(id);
    return { ok: true, data: undefined, message: input.status === "resolved" ? "Reclamo resuelto." : "Reclamo rechazado." };
  } catch (e) {
    return fail(e);
  }
}

export async function voidWarrantyAction(warrantyId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("warranties:write");
    const id = uuid.parse(warrantyId);
    const reason = reasonSchema.parse(formData.get("reason"));
    const { error, count } = await ctx.supabase
      .from("warranties")
      .update({ status: "voided", voided_reason: reason }, { count: "exact" })
      .eq("id", id)
      .eq("tenant_id", ctx.tenant.id)
      .neq("status", "voided");
    if (error) throw error;
    if (!count) return { ok: false, error: "La garantía no existe o ya estaba anulada." };
    revalidateWarranty(id);
    return { ok: true, data: undefined, message: "Garantía anulada." };
  } catch (e) {
    return fail(e);
  }
}

// ── Políticas (Configuración) ───────────────────────────────────────────────

export async function savePolicyAction(id: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const obj = formObject(formData);
    if (!id) obj.is_active = "on";
    const input = policySchema.parse(obj);
    const { error } = id
      ? await ctx.supabase.from("warranty_policies").update(input).eq("id", uuid.parse(id)).eq("tenant_id", ctx.tenant.id)
      : await ctx.supabase.from("warranty_policies").insert({ ...input, tenant_id: ctx.tenant.id });
    if (error) throw error;
    revalidatePath("/settings/warranties");
    return { ok: true, data: undefined, message: id ? "Política actualizada." : "Política creada." };
  } catch (e) {
    return fail(e);
  }
}

export async function setDefaultPolicyAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("settings:manage");
    const { error } = await ctx.supabase.rpc("set_default_warranty_policy", { p_policy: uuid.parse(id) });
    if (error) throw error;
    revalidatePath("/settings/warranties");
    return { ok: true, data: undefined, message: "Política por defecto actualizada." };
  } catch (e) {
    return fail(e);
  }
}
