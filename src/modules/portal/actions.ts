"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { uuid } from "@/lib/validation/schemas";
import { portalLinkSchema } from "@/modules/automations/schema";

/** Crea un enlace al portal. El token se muestra una sola vez: la base solo guarda su hash. */
export async function createPortalLinkAction(orderId: string, formData: FormData): Promise<ActionResult<{ url: string }>> {
  try {
    const ctx = await authorize("repairs:write");
    const { days } = portalLinkSchema.parse(formObject(formData));
    const { data: token, error } = await ctx.supabase.rpc("create_portal_link", { p_order: uuid.parse(orderId), p_days: days });
    if (error) throw error;
    revalidatePath(`/repairs/${orderId}`);
    return { ok: true, data: { url: `${publicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/portal/${token}` }, message: "Enlace creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function revokePortalLinkAction(orderId: string, linkId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("repairs:write");
    const { error } = await ctx.supabase.rpc("revoke_portal_link", { p_link: uuid.parse(linkId) });
    if (error) throw error;
    revalidatePath(`/repairs/${orderId}`);
    return { ok: true, data: undefined, message: "Enlace revocado: ya no se puede abrir." };
  } catch (e) {
    return fail(e);
  }
}
