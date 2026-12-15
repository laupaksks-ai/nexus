"use server";

import { revalidatePath } from "next/cache";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { serviceSchema } from "@/lib/validation/booking";
import { uuidSchema } from "@/lib/validation/schemas";

export async function saveServiceAction(serviceId: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("services:manage");
    const input = serviceSchema.parse(formObject(formData));
    const query = serviceId
      ? ctx.supabase.from("services").update(input).eq("tenant_id", ctx.tenant.id).eq("id", uuidSchema.parse(serviceId))
      : ctx.supabase.from("services").insert({ ...input, tenant_id: ctx.tenant.id });
    const { error } = await query;
    if (error) throw error;
    revalidatePath("/services");
    return { ok: true, data: undefined, message: serviceId ? "Servicio actualizado." : "Servicio creado." };
  } catch (e) {
    return fail(e);
  }
}

export async function toggleServiceAction(serviceId: string, active: boolean): Promise<ActionResult> {
  try {
    const ctx = await authorize("services:manage");
    const { error } = await ctx.supabase.from("services").update({ active }).eq("tenant_id", ctx.tenant.id).eq("id", uuidSchema.parse(serviceId));
    if (error) throw error;
    revalidatePath("/services");
    return { ok: true, data: undefined, message: active ? "Servicio activado." : "Servicio pausado. Ya no se ofrece para nuevas reservas." };
  } catch (e) {
    return fail(e);
  }
}
