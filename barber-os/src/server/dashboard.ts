import "server-only";
import type { TenantContext } from "@/lib/auth/session";
import type { DateRange } from "@/lib/dates";
import type { AppointmentStatus, DashboardSummary } from "@/types/domain";

export interface UpcomingAppointment {
  id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  customer: string;
  service: string;
  employee: string;
  color: string;
}

/**
 * Datos del panel. Todo se lee con el JWT del usuario: RLS limita lo que ve
 * cada rol (un barbero solo su agenda; sin finanzas, importes en null).
 */
export async function getDashboard(ctx: TenantContext, range: DateRange) {
  const [summary, upcoming] = await Promise.all([
    ctx.supabase.rpc("dashboard_summary", { p_tenant: ctx.tenant.id, p_from: range.from, p_to: range.to }),
    ctx.supabase
      .from("appointments")
      .select("id, starts_at, ends_at, status, customers(full_name), services(name), employees(display_name, color)")
      .eq("tenant_id", ctx.tenant.id)
      .in("status", ["pending", "confirmed"])
      .gte("ends_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(6),
  ]);
  if (summary.error) throw summary.error;
  if (upcoming.error) throw upcoming.error;

  type Row = {
    id: string;
    starts_at: string;
    ends_at: string;
    status: AppointmentStatus;
    customers: { full_name: string } | null;
    services: { name: string } | null;
    employees: { display_name: string; color: string } | null;
  };
  const items: UpcomingAppointment[] = ((upcoming.data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    status: r.status,
    customer: r.customers?.full_name ?? "Cliente",
    service: r.services?.name ?? "Servicio",
    employee: r.employees?.display_name ?? "—",
    color: r.employees?.color ?? "#a1a1aa",
  }));

  return { summary: normalize(summary.data as DashboardSummary), upcoming: items };
}

/** Postgres devuelve numeric como string dentro de JSON en algunos drivers: lo normalizamos. */
function normalize(s: DashboardSummary): DashboardSummary {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const period = (p: DashboardSummary["range"]) => ({
    ...p,
    appointments: Number(p.appointments),
    completed: Number(p.completed),
    cancelled: Number(p.cancelled),
    no_show: Number(p.no_show),
    scheduled: Number(p.scheduled),
    booked_minutes: Number(p.booked_minutes),
    available_minutes: Number(p.available_minutes),
    occupancy: num(p.occupancy),
    revenue: num(p.revenue),
    tips: num(p.tips),
    avg_ticket: num(p.avg_ticket),
    new_customers: Number(p.new_customers),
    active_staff: Number(p.active_staff),
  });
  return {
    ...s,
    range: period(s.range),
    previous: period(s.previous),
    today: period(s.today),
    month: period(s.month),
    series: s.series.map((d) => ({ date: d.date, appointments: Number(d.appointments), revenue: num(d.revenue) })),
  };
}
