"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOrg } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { uuid } from "@/lib/validation/schemas";

/** Marca como leídas las alertas indicadas (o todas). No las resuelve: se resuelven solas cuando la situación se corrige. */
export async function markNotificationsReadAction(ids: string[] | null): Promise<ActionResult> {
  try {
    const ctx = await requireOrg();
    const list = ids === null ? null : z.array(uuid).max(500).parse(ids);
    const { error } = await ctx.supabase.rpc("mark_notifications_read", { p_org: ctx.org.id, p_ids: list });
    if (error) throw error;
    revalidatePath("/notifications");
    revalidatePath("/", "layout");
    return { ok: true, data: undefined, message: "Alertas marcadas como leídas." };
  } catch (e) {
    return fail(e);
  }
}
