"use server";

import { revalidatePath } from "next/cache";
import { authorizeRead } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { uuid } from "@/lib/validation/schemas";

/** Marca como leídas las notificaciones propias (todas, o las indicadas). */
export async function markNotificationsReadAction(ids?: string[]): Promise<ActionResult> {
  try {
    const ctx = await authorizeRead("dashboard:read");
    const { error } = await ctx.supabase.rpc("mark_notifications_read", {
      p_tenant: ctx.tenant.id,
      p_ids: ids ? ids.map((i) => uuid.parse(i)) : undefined,
    });
    if (error) throw error;
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (e) {
    return fail(e);
  }
}
