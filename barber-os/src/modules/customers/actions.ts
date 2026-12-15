"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { customerSchema } from "@/lib/validation/booking";
import { uuidSchema } from "@/lib/validation/schemas";

export async function saveCustomerAction(customerId: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:manage");
    const id = uuidSchema.parse(customerId);
    const input = customerSchema.parse(formObject(formData));
    const { data: current, error: readError } = await ctx.supabase.from("customers").select("marketing_consent").eq("tenant_id", ctx.tenant.id).eq("id", id).maybeSingle();
    if (readError) throw readError;
    if (!current) return { ok: false, error: "No encontramos al cliente." };
    const consentChanged = current.marketing_consent !== input.marketing_consent;
    const { error } = await ctx.supabase
      .from("customers")
      .update({
        ...input,
        ...(consentChanged
          ? input.marketing_consent
            ? { marketing_consent_at: new Date().toISOString(), consent_source: "in_person" }
            : { marketing_consent_at: null, consent_source: null }
          : {}),
      })
      .eq("tenant_id", ctx.tenant.id)
      .eq("id", id);
    if (error) throw error;
    revalidatePath(`/customers/${id}`);
    revalidatePath("/customers");
    return { ok: true, data: undefined, message: "Ficha actualizada." };
  } catch (e) {
    return fail(e);
  }
}

export async function archiveCustomerAction(customerId: string, archived: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("customers:manage");
    const id = uuidSchema.parse(customerId);
    const { error } = await ctx.supabase.from("customers").update({ archived_at: archived ? new Date().toISOString() : null }).eq("tenant_id", ctx.tenant.id).eq("id", id);
    if (error) throw error;
    revalidatePath(`/customers/${id}`);
    revalidatePath("/customers");
    return { ok: true, data: undefined, message: archived ? "Cliente archivado. Su historial se conserva." : "Cliente restaurado." };
  } catch (e) {
    return fail(e);
  }
}
