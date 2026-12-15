"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { bookingSettingsSchema } from "@/lib/validation/booking";

export async function saveBookingSettingsAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("tenant:update");
    const input = bookingSettingsSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.from("tenants").update({ booking_settings: input }).eq("id", ctx.tenant.id);
    if (error) throw error;
    revalidatePath("/settings/booking");
    return { ok: true, data: undefined, message: "Ajustes de reservas guardados." };
  } catch (e) {
    return fail(e);
  }
}
