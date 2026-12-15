"use server";

import { createClient } from "@/lib/supabase/server";
import { fail, type ActionResult } from "@/lib/errors";
import { formObject } from "@/lib/form";
import { dateSchema, publicBookingSchema, tokenSchema, waitlistSchema } from "@/lib/validation/booking";
import { z } from "zod";

/**
 * Acciones de la página pública de reservas. No requieren sesión: todas las
 * reglas (disponibilidad, límites anti-abuso, estado de la suscripción) se
 * aplican dentro de las funciones public_* de la base de datos.
 */
const publicSlug = z.string().trim().toLowerCase().min(3).max(60).regex(/^[a-z0-9-]+$/);

export interface PublicSlot {
  starts_at: string;
  employee_ids: string[];
}

export async function getPublicSlotsAction(slug: string, serviceId: string, employeeId: string | null, date: string): Promise<ActionResult<PublicSlot[]>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("public_available_slots", {
      p_slug: publicSlug.parse(slug),
      p_service: z.uuid().parse(serviceId),
      p_employee: employeeId ? z.uuid().parse(employeeId) : null,
      p_date: dateSchema.parse(date),
    });
    if (error) throw error;
    return { ok: true, data: (data ?? []) as PublicSlot[] };
  } catch (e) {
    return fail(e);
  }
}

export interface BookingConfirmation {
  appointment_id: string;
  token: string;
  starts_at: string;
  employee: string;
  service: string;
  status: "pending" | "confirmed";
}

export async function publicBookAction(slug: string, formData: FormData): Promise<ActionResult<BookingConfirmation>> {
  try {
    const input = publicBookingSchema.parse(formObject(formData));
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("public_book", {
      p_slug: publicSlug.parse(slug),
      p_service: input.service_id,
      p_employee: input.employee_id,
      p_starts_at: input.starts_at,
      p_name: input.name,
      p_phone: input.phone,
      p_email: input.email,
      p_notes: input.notes,
      p_marketing_consent: input.marketing_consent,
    });
    if (error) throw error;
    return { ok: true, data: data as BookingConfirmation };
  } catch (e) {
    return fail(e);
  }
}

export async function joinWaitlistAction(slug: string, formData: FormData): Promise<ActionResult> {
  try {
    const input = waitlistSchema.parse(formObject(formData));
    const supabase = await createClient();
    const { error } = await supabase.rpc("public_join_waitlist", {
      p_slug: publicSlug.parse(slug),
      p_service: input.service_id,
      p_employee: input.employee_id,
      p_date: input.date,
      p_name: input.name,
      p_phone: input.phone,
    });
    if (error) throw error;
    return { ok: true, data: undefined, message: "Te anotamos en la lista de espera. La barbería te va a contactar si se libera un lugar." };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelByTokenAction(token: string, reason: string): Promise<ActionResult> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("public_cancel", { p_token: tokenSchema.parse(token), p_reason: z.string().trim().max(300).parse(reason) || null });
    if (error) throw error;
    return { ok: true, data: undefined, message: "Turno cancelado." };
  } catch (e) {
    return fail(e);
  }
}

export async function rescheduleByTokenAction(token: string, startsAt: string): Promise<ActionResult> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("public_reschedule", { p_token: tokenSchema.parse(token), p_starts_at: z.iso.datetime({ offset: true }).parse(startsAt) });
    if (error) throw error;
    return { ok: true, data: undefined, message: "Turno reprogramado." };
  } catch (e) {
    return fail(e);
  }
}
