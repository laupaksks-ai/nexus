"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can } from "@/lib/auth/permissions";
import { authorize, type TenantContext } from "@/lib/auth/session";
import { timeIn, zonedToUtc } from "@/lib/dates";
import { AppError, fail, ForbiddenError, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { appointmentCreateSchema, cancelSchema, dateSchema, quickPaymentSchema, rescheduleSchema } from "@/lib/validation/booking";
import { uuidSchema } from "@/lib/validation/schemas";

function refresh() {
  revalidatePath("/agenda");
  revalidatePath("/dashboard");
  revalidatePath("/customers", "layout");
}

/** El barbero solo opera su propia agenda; recepción y gerencia, la de todos. */
async function assertCanManageEmployee(ctx: TenantContext, employeeId: string) {
  if (can(ctx.role, "appointments:manage_all")) return;
  if (!can(ctx.role, "appointments:manage_own")) throw new ForbiddenError();
  const { data } = await ctx.supabase.from("employees").select("user_id").eq("id", employeeId).maybeSingle();
  if (!data || data.user_id !== ctx.user.id) throw new ForbiddenError("Solo podés gestionar tu propia agenda.");
}

async function assertOffersService(ctx: TenantContext, employeeId: string, serviceId: string) {
  const { data, error } = await ctx.supabase.from("employee_services").select("service_id").eq("employee_id", employeeId).eq("service_id", serviceId).maybeSingle();
  if (error) throw error;
  if (!data) throw new AppError("Ese barbero no ofrece este servicio. Habilitalo en Equipo.");
}

export interface SlotOption {
  time: string;
  employee_ids: string[];
}

export async function getSlotsAction(serviceId: string, employeeId: string | null, date: string): Promise<ActionResult<SlotOption[]>> {
  try {
    const ctx = await authorize();
    const { data, error } = await ctx.supabase.rpc("staff_available_slots", {
      p_tenant: ctx.tenant.id,
      p_service: uuidSchema.parse(serviceId),
      p_employee: employeeId ? uuidSchema.parse(employeeId) : null,
      p_date: dateSchema.parse(date),
    });
    if (error) throw error;
    const byTime = new Map<string, string[]>();
    for (const s of (data ?? []) as { employee_id: string; starts_at: string }[]) {
      const t = timeIn(s.starts_at, ctx.tenant.timezone);
      byTime.set(t, [...(byTime.get(t) ?? []), s.employee_id]);
    }
    return { ok: true, data: [...byTime.entries()].sort().map(([time, employee_ids]) => ({ time, employee_ids })) };
  } catch (e) {
    return fail(e);
  }
}

export interface CustomerHit {
  id: string;
  full_name: string;
  phone: string;
}

export async function searchCustomersAction(query: string): Promise<ActionResult<CustomerHit[]>> {
  try {
    const ctx = await authorize();
    const q = z.string().trim().min(2).max(60).parse(query);
    const phone = /\d{6,}/.test(q.replace(/\D/g, "")) ? q.replace(/\D/g, "") : null;
    let req = ctx.supabase.from("customers").select("id, full_name, phone").eq("tenant_id", ctx.tenant.id).is("archived_at", null).limit(8);
    req = phone ? req.like("phone", `%${phone}%`) : req.ilike("full_name", `%${q.replace(/[%_\\]/g, "")}%`);
    const { data, error } = await req.order("full_name");
    if (error) throw error;
    return { ok: true, data: data ?? [] };
  } catch (e) {
    return fail(e);
  }
}

export async function createAppointmentAction(formData: FormData): Promise<ActionResult<{ id: string }>> {
  try {
    const ctx = await authorize();
    const input = appointmentCreateSchema.parse(formObject(formData));
    await assertCanManageEmployee(ctx, input.employee_id);
    await assertOffersService(ctx, input.employee_id, input.service_id);

    let customerId = input.customer_id;
    if (!customerId) {
      const { data, error } = await ctx.supabase.rpc("find_or_create_customer", {
        p_tenant: ctx.tenant.id,
        p_name: input.customer_name!,
        p_phone: input.customer_phone!,
        p_source: input.source === "walk_in" ? "walk_in" : input.source === "whatsapp" ? "whatsapp" : "staff",
      });
      if (error) throw error;
      customerId = data as string;
    }
    const { data: custom } = await ctx.supabase.from("employee_services").select("custom_price, custom_duration_min").eq("employee_id", input.employee_id).eq("service_id", input.service_id).maybeSingle();
    const starts = zonedToUtc(input.date, input.time, ctx.tenant.timezone);
    const { data, error } = await ctx.supabase
      .from("appointments")
      .insert({
        tenant_id: ctx.tenant.id,
        customer_id: customerId,
        employee_id: input.employee_id,
        service_id: input.service_id,
        starts_at: starts.toISOString(),
        ends_at: custom?.custom_duration_min ? new Date(starts.getTime() + custom.custom_duration_min * 60_000).toISOString() : undefined,
        price: custom?.custom_price ?? undefined,
        status: "confirmed",
        source: input.source,
        notes: input.notes,
      })
      .select("id")
      .single();
    if (error) throw error;
    refresh();
    return { ok: true, data: { id: data.id }, message: "Turno agendado." };
  } catch (e) {
    return fail(e);
  }
}

const TRANSITIONS: Record<string, string[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["completed", "no_show", "cancelled"],
  no_show: ["confirmed"],
};

export async function setAppointmentStatusAction(id: string, status: "confirmed" | "completed" | "no_show" | "cancelled", reason?: string): Promise<ActionResult> {
  try {
    const ctx = await authorize();
    const { data: appt, error: readError } = await ctx.supabase.from("appointments").select("id, status, employee_id").eq("tenant_id", ctx.tenant.id).eq("id", uuidSchema.parse(id)).maybeSingle();
    if (readError) throw readError;
    if (!appt) throw new AppError("No encontramos el turno.");
    await assertCanManageEmployee(ctx, appt.employee_id);
    if (!(TRANSITIONS[appt.status] ?? []).includes(status)) throw new AppError("Ese cambio de estado no está permitido.");
    const patch: Record<string, unknown> = { status };
    if (status === "cancelled") patch.cancel_reason = cancelSchema.parse({ reason }).reason;
    const { error } = await ctx.supabase.from("appointments").update(patch).eq("id", appt.id);
    if (error) throw error;
    refresh();
    const messages = { confirmed: "Turno confirmado.", completed: "Turno completado.", no_show: "Marcado como ausente.", cancelled: "Turno cancelado. El horario quedó libre." };
    return { ok: true, data: undefined, message: messages[status] };
  } catch (e) {
    return fail(e);
  }
}

export async function rescheduleAppointmentAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize();
    const input = rescheduleSchema.parse(formObject(formData));
    const { data: appt, error: readError } = await ctx.supabase
      .from("appointments")
      .select("id, status, employee_id, service_id, starts_at, ends_at")
      .eq("tenant_id", ctx.tenant.id)
      .eq("id", uuidSchema.parse(id))
      .maybeSingle();
    if (readError) throw readError;
    if (!appt) throw new AppError("No encontramos el turno.");
    if (!["pending", "confirmed"].includes(appt.status)) throw new AppError("Solo se reprograman turnos pendientes o confirmados.");
    await assertCanManageEmployee(ctx, appt.employee_id);
    if (input.employee_id !== appt.employee_id) {
      await assertCanManageEmployee(ctx, input.employee_id);
      await assertOffersService(ctx, input.employee_id, appt.service_id);
    }
    const duration = Date.parse(appt.ends_at) - Date.parse(appt.starts_at);
    const starts = zonedToUtc(input.date, input.time, ctx.tenant.timezone);
    const { error } = await ctx.supabase
      .from("appointments")
      .update({ starts_at: starts.toISOString(), ends_at: new Date(starts.getTime() + duration).toISOString(), employee_id: input.employee_id })
      .eq("id", appt.id);
    if (error) throw error;
    refresh();
    return { ok: true, data: undefined, message: "Turno reprogramado." };
  } catch (e) {
    return fail(e);
  }
}

export async function chargeAppointmentAction(id: string, formData: FormData): Promise<ActionResult> {
  try {
    const ctx = await authorize("payments:create");
    const input = quickPaymentSchema.parse(formObject(formData));
    const { error } = await ctx.supabase.rpc("charge_appointment", {
      p_appointment: uuidSchema.parse(id),
      p_method: input.method,
      p_amount: input.amount,
      p_tip: input.tip,
      p_note: input.note,
    });
    if (error) throw error;
    refresh();
    return { ok: true, data: undefined, message: "Cobro registrado." };
  } catch (e) {
    return fail(e);
  }
}

export async function updateWaitlistAction(id: string, status: "contacted" | "booked" | "cancelled"): Promise<ActionResult> {
  try {
    const ctx = await authorize("appointments:manage_all");
    const s = z.enum(["contacted", "booked", "cancelled"]).parse(status);
    const { error } = await ctx.supabase.from("waitlist_entries").update({ status: s }).eq("tenant_id", ctx.tenant.id).eq("id", uuidSchema.parse(id));
    if (error) throw error;
    revalidatePath("/agenda");
    return { ok: true, data: undefined, message: "Lista de espera actualizada." };
  } catch (e) {
    return fail(e);
  }
}
