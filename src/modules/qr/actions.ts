"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { uuid } from "@/lib/validation/schemas";

/** Regenera el token QR: las etiquetas impresas anteriores dejan de funcionar. */
export async function rotateQrAction(animalId: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("qr:rotate");
    const id = uuid.parse(animalId);
    const { error } = await ctx.supabase.rpc("rotate_animal_qr", { p_animal: id });
    if (error) throw error;
    revalidatePath(`/animals/${id}`);
    return { ok: true, data: undefined, message: "Código QR regenerado. Imprimí la nueva etiqueta: la anterior ya no funciona." };
  } catch (e) {
    return fail(e);
  }
}
