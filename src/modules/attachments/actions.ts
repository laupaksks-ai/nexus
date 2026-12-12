"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { uuid } from "@/lib/validation/schemas";
import { BUCKET } from "@/server/storage";

/** Elimina un adjunto (supervisores/administradores). Queda registrado en la auditoría con una copia de sus datos. */
export async function deleteAttachmentAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("records:void");
    const attId = uuid.parse(id);
    const { data: att, error } = await ctx.supabase.from("attachments").select("id, storage_path, animal_id").eq("org_id", ctx.org.id).eq("id", attId).maybeSingle();
    if (error) throw error;
    if (!att) return { ok: false, error: "El archivo no existe." };
    const { error: delErr } = await ctx.supabase.from("attachments").delete().eq("org_id", ctx.org.id).eq("id", attId);
    if (delErr) throw delErr;
    await ctx.supabase.storage.from(BUCKET).remove([att.storage_path]);
    if (att.animal_id) {
      await ctx.supabase.from("animals").update({ photo_path: null }).eq("org_id", ctx.org.id).eq("id", att.animal_id).eq("photo_path", att.storage_path);
      revalidatePath(`/animals/${att.animal_id}`);
    }
    return { ok: true, data: undefined, message: "Archivo eliminado." };
  } catch (e) {
    return fail(e);
  }
}
