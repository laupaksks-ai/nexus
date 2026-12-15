"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { authorize } from "@/lib/auth/session";
import { zonedToUtc } from "@/lib/dates";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { employeeSchema, timeOffSchema, weeklyScheduleSchema } from "@/lib/validation/booking";
import { uuidSchema } from "@/lib/validation/schemas";

function refresh(employeeId?: string) {
  revalidatePath("/team");
  if (employeeId) revalidatePath(`/team/${employeeId}`);
  revalidatePath("/agenda");
}

export async function saveEmployeeAction(employeeId: string | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize("employees:manage");
    const input = employeeSchema.parse(formObject(formData));
    if (employeeId) {
      const { error } = await ctx.supabase.from("employees").update(input).eq("tenant_id", ctx.tenant.id).eq("id", uuidSchema.parse(employeeId));
      if (error) throw error;
      refresh(employeeId);
      return { ok: true, data: { id: employeeId }, message: "Datos guardados." };
    }
    const { data, error } = await ctx.supabase.from("employees").insert({ ...input, tenant_id: ctx.tenant.id }).select("id").single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id }, message: "Barbero agregado. Ahora definí sus servicios y horarios." };
  } catch (e) {
    return fail(e);
  }
}

export async function setEmployeeServicesAction(employeeId: string, serviceIds: string[]): Promise<ActionResult> {
  try {
    const ctx = await authorize("employees:manage");
    const ids = z.array(uuidSchema).max(200).parse(serviceIds);
    const { error } = await ctx.supabase.rpc("set_employee_services", { p_employee: uuidSchema.parse(employeeId), p_services: ids });
    if (error) throw error;
    refresh(employeeId);
    return { ok: true, data: undefined, message: "Servicios actualizados." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveWeeklyScheduleAction(employeeId: string, schedule: unknown): Promise<ActionResult> {
  try {
    const ctx = await authorize("schedule:manage");
    const input = weeklyScheduleSchema.parse(schedule);
    const { error } = await ctx.supabase.rpc("set_weekly_schedule", { p_employee: uuidSchema.parse(employeeId), p_hours: input.hours, p_breaks: input.breaks });
    if (error) throw error;
    refresh(employeeId);
    return { ok: true, data: undefined, message: "Horario guardado." };
  } catch (e) {
    return fail(e);
  }
}

export async function addTimeOffAction(formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("schedule:manage");
    const input = timeOffSchema.parse(formObject(formData));
    const tz = ctx.tenant.timezone;
    const { error } = await ctx.supabase.from("time_off").insert({
      tenant_id: ctx.tenant.id,
      employee_id: input.employee_id,
      kind: input.employee_id ? (input.kind === "vacation" ? "vacation" : "block") : input.kind === "holiday" ? "holiday" : "closure",
      starts_at: zonedToUtc(input.from_date, input.from_time, tz).toISOString(),
      ends_at: zonedToUtc(input.to_date, input.to_time, tz).toISOString(),
      reason: input.reason,
    });
    if (error) throw error;
    refresh(input.employee_id ?? undefined);
    revalidatePath("/settings/booking");
    return { ok: true, data: undefined, message: "Bloqueo guardado. Esos horarios ya no se ofrecen." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteTimeOffAction(id: string): Promise<ActionResult> {
  try {
    const ctx = await authorize("schedule:manage");
    const { error } = await ctx.supabase.from("time_off").delete().eq("tenant_id", ctx.tenant.id).eq("id", uuidSchema.parse(id));
    if (error) throw error;
    refresh();
    revalidatePath("/settings/booking");
    return { ok: true, data: undefined, message: "Bloqueo eliminado." };
  } catch (e) {
    return fail(e);
  }
}
