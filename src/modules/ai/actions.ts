"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";

export async function deleteConversationAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("ai:use");
    const { error, count } = await ctx.supabase.from("ai_conversations").delete({ count: "exact" }).eq("id", z.uuid().parse(id)).eq("org_id", ctx.org.id);
    if (error) throw error;
    if (!count) return { ok: false, error: "Conversación no encontrada." };
    revalidatePath("/ai");
    return { ok: true, data: undefined, message: "Conversación eliminada." };
  } catch (e) {
    return fail(e);
  }
}
