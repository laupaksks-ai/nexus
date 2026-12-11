"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { professionalValidationSchema, protocolSchema, uuid } from "@/lib/validation/schemas";

function touch() {
  revalidatePath("/settings/protocols");
  revalidatePath("/calendar");
}

/** Alta o edición. Editar un protocolo validado lo devuelve a borrador (lo hace la base). */
export async function saveProtocolAction(id: string | null, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("protocols:manage");
    const v = protocolSchema.parse(formObject(formData));
    const q = id
      ? ctx.supabase.from("protocols").update(v).eq("org_id", ctx.org.id).eq("id", uuid.parse(id))
      : ctx.supabase.from("protocols").insert({ ...v, org_id: ctx.org.id, status: "draft" });
    const { error } = await q;
    if (error) throw error;
    touch();
    return { ok: true, data: undefined, message: id ? "Protocolo actualizado." : "Protocolo creado como borrador." };
  } catch (e) {
    return fail(e);
  }
}

export async function validateProtocolAction(id: string, input: { name: string; license: string; confirm: boolean }): Promise<ActionResult> {
  try {
    const ctx = await authorize("protocols:validate");
    const v = professionalValidationSchema.parse(input);
    const { error } = await ctx.supabase
      .from("protocols")
      .update({ status: "validated", validated_by_name: v.name, validated_license: v.license, validated_at: new Date().toISOString() })
      .eq("org_id", ctx.org.id)
      .eq("id", uuid.parse(id));
    if (error) throw error;
    touch();
    return { ok: true, data: undefined, message: "Validación registrada." };
  } catch (e) {
    return fail(e);
  }
}

export async function setProtocolStatusAction(id: string, status: "draft" | "archived"): Promise<ActionResult> {
  try {
    const ctx = await authorize("protocols:manage");
    const s = z.enum(["draft", "archived"]).parse(status);
    const { error } = await ctx.supabase
      .from("protocols")
      .update({ status: s, validated_by_name: null, validated_license: null, validated_at: null })
      .eq("org_id", ctx.org.id)
      .eq("id", uuid.parse(id));
    if (error) throw error;
    touch();
    return { ok: true, data: undefined, message: s === "archived" ? "Protocolo archivado." : "Protocolo devuelto a borrador." };
  } catch (e) {
    return fail(e);
  }
}

export async function generateProtocolTasksAction(id: string, horizon: number): Promise<ActionResult<{ created: number }>> {
  try {
    const ctx = await authorize("protocols:manage");
    const h = z.number().int().min(7).max(365).parse(horizon);
    const { data, error } = await ctx.supabase.rpc("generate_protocol_tasks", { p_protocol: uuid.parse(id), p_horizon_days: h });
    if (error) throw error;
    const created = (data as number) ?? 0;
    touch();
    revalidatePath("/dashboard");
    return { ok: true, data: { created }, message: created ? `${created} tareas agendadas.` : "No hay tareas nuevas para agendar en ese plazo." };
  } catch (e) {
    return fail(e);
  }
}
