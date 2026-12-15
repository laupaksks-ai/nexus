import "server-only";
import type { TenantContext } from "@/lib/auth/session";
import { addDays, zonedToUtc, type DateString } from "@/lib/dates";

import type { AppointmentStatus } from "@/lib/appointments";

export interface AgendaAppointment {
  id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  source: string;
  price: number;
  notes: string | null;
  cancel_reason: string | null;
  employee_id: string;
  service_id: string;
  customer: { id: string; full_name: string; phone: string } | null;
  service: string;
  paid: number;
}

/** Turnos del día (en la zona de la barbería). RLS limita al barbero a los suyos. */
export async function getDayAppointments(ctx: TenantContext, date: DateString, employeeId?: string): Promise<AgendaAppointment[]> {
  const tz = ctx.tenant.timezone;
  const from = zonedToUtc(date, "00:00", tz).toISOString();
  const to = zonedToUtc(addDays(date, 1), "00:00", tz).toISOString();
  let q = ctx.supabase
    .from("appointments")
    .select("id, starts_at, ends_at, status, source, price, notes, cancel_reason, employee_id, service_id, customers(id, full_name, phone), services(name), payments(amount)")
    .eq("tenant_id", ctx.tenant.id)
    .gte("starts_at", from)
    .lt("starts_at", to)
    .order("starts_at");
  if (employeeId) q = q.eq("employee_id", employeeId);
  const { data, error } = await q;
  if (error) throw error;
  type Row = Omit<AgendaAppointment, "customer" | "service" | "paid" | "price"> & {
    price: number | string;
    customers: AgendaAppointment["customer"];
    services: { name: string } | null;
    payments: { amount: number | string }[] | null;
  };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    status: r.status,
    source: r.source,
    price: Number(r.price),
    notes: r.notes,
    cancel_reason: r.cancel_reason,
    employee_id: r.employee_id,
    service_id: r.service_id,
    customer: r.customers,
    service: r.services?.name ?? "Servicio",
    paid: (r.payments ?? []).reduce((s, p) => s + Number(p.amount), 0),
  }));
}
