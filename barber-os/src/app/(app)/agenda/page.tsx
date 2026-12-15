import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { addDays, isDateString, todayIn } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { uuidSchema } from "@/lib/validation/schemas";
import { AppointmentCard, WaitlistActions } from "@/modules/agenda/agenda-view";
import { NewAppointmentDialog, type EmployeeOption, type ServiceOption } from "@/modules/agenda/appointment-dialogs";
import { getDayAppointments } from "@/server/agenda";

export const metadata: Metadata = { title: "Agenda" };

export default async function AgendaPage({ searchParams }: PageProps<"/agenda">) {
  const ctx = await requireTenant();
  const viewAll = can(ctx.role, "appointments:view_all");
  if (!viewAll && !can(ctx.role, "appointments:view_own")) return null;
  const sp = await searchParams;
  const tz = ctx.tenant.timezone;
  const today = todayIn(tz);
  const date = typeof sp.date === "string" && isDateString(sp.date) ? sp.date : today;
  const filter = viewAll && typeof sp.employee === "string" && uuidSchema.safeParse(sp.employee).success ? sp.employee : undefined;

  const [appointments, { data: emps, error }, { data: svcs }, { data: links }, waitlist] = await Promise.all([
    getDayAppointments(ctx, date, filter),
    ctx.supabase.from("employees").select("id, display_name, color, user_id, active").eq("tenant_id", ctx.tenant.id).order("display_name"),
    ctx.supabase.from("services").select("id, name, duration_min, price").eq("tenant_id", ctx.tenant.id).eq("active", true).order("sort_order").order("name"),
    ctx.supabase.from("employee_services").select("employee_id, service_id").eq("tenant_id", ctx.tenant.id),
    viewAll
      ? ctx.supabase.from("waitlist_entries").select("id, full_name, phone, desired_date, service_id, status").eq("tenant_id", ctx.tenant.id).eq("desired_date", date).in("status", ["waiting", "contacted"]).order("created_at")
      : Promise.resolve({ data: [] as { id: string; full_name: string; phone: string; desired_date: string; service_id: string; status: string }[] }),
  ]);
  if (error) throw error;

  const employees: EmployeeOption[] = (emps ?? []).map((e) => ({
    id: e.id,
    name: e.display_name,
    color: e.color,
    service_ids: (links ?? []).filter((l) => l.employee_id === e.id).map((l) => l.service_id),
  }));
  const ownEmployee = (emps ?? []).find((e) => e.user_id === ctx.user.id);
  const manageAll = can(ctx.role, "appointments:manage_all");
  const bookable = employees.filter((e) => (emps ?? []).find((x) => x.id === e.id)?.active && (manageAll || e.id === ownEmployee?.id));
  const services: ServiceOption[] = (svcs ?? []).map((s) => ({ ...s, price: Number(s.price) }));
  const canCharge = can(ctx.role, "payments:create");
  const serviceName = new Map(services.map((s) => [s.id, s.name]));

  const active = appointments.filter((a) => a.status !== "cancelled");
  const expected = active.filter((a) => a.status !== "no_show").reduce((s, a) => s + a.price, 0);
  const columns = (filter ? employees.filter((e) => e.id === filter) : employees.filter((e) => appointments.some((a) => a.employee_id === e.id) || bookable.some((b) => b.id === e.id))).filter(
    (e) => viewAll || e.id === ownEmployee?.id,
  );
  const href = (d: string) => `/agenda?date=${d}${filter ? `&employee=${filter}` : ""}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agenda"
        description={viewAll ? "Turnos de todo el equipo." : "Tus turnos."}
        actions={
          bookable.length && services.length ? (
            <NewAppointmentDialog
              services={services}
              employees={bookable}
              date={date < today ? today : date}
              defaultEmployee={filter ?? (manageAll ? undefined : ownEmployee?.id)}
              trigger={
                <Button>
                  <Plus /> Nuevo turno
                </Button>
              }
            />
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-lg border border-border bg-card/60 p-0.5">
          <Link href={href(addDays(date, -1))} aria-label="Día anterior" className="pressable rounded-md p-1.5 hover:bg-accent">
            <ChevronLeft className="size-4" />
          </Link>
          <Link href={href(today)} className={`pressable rounded-md px-3 py-1 text-xs font-medium hover:bg-accent ${date === today ? "bg-secondary" : ""}`}>
            Hoy
          </Link>
          <Link href={href(addDays(date, 1))} aria-label="Día siguiente" className="pressable rounded-md p-1.5 hover:bg-accent">
            <ChevronRight className="size-4" />
          </Link>
        </div>
        <form action="/agenda" className="flex flex-wrap items-center gap-2">
          <label htmlFor="agenda-date" className="sr-only">
            Fecha
          </label>
          <input id="agenda-date" type="date" name="date" defaultValue={date} className="h-8 rounded-md border border-input bg-card/60 px-2 text-xs [color-scheme:dark]" />
          {viewAll ? (
            <>
              <label htmlFor="agenda-employee" className="sr-only">
                Barbero
              </label>
              <select id="agenda-employee" name="employee" defaultValue={filter ?? ""} className="h-8 rounded-md border border-input bg-card/60 px-2 text-xs">
                <option value="">Todo el equipo</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </>
          ) : null}
          <button type="submit" className="pressable h-8 rounded-md border border-border px-2.5 text-xs font-medium hover:bg-accent">
            Ver
          </button>
        </form>
        <p className="ml-auto text-sm text-muted-foreground first-letter:uppercase">
          {formatDate(date, tz, { weekday: "long", day: "numeric", month: "long" })} · {active.length} {active.length === 1 ? "turno" : "turnos"}
          {can(ctx.role, "finance:view") ? ` · ${formatMoney(expected, ctx.tenant.currency)} previstos` : ""}
        </p>
      </div>

      {employees.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Primero cargá tu equipo" description="Agregá barberos, sus servicios y horarios en la sección Equipo." />
      ) : columns.length === 0 || (appointments.length === 0 && !bookable.length) ? (
        <EmptyState icon={CalendarDays} title="Sin turnos este día" />
      ) : (
        <div className="overflow-x-auto pb-2">
          <div className="grid gap-6 md:auto-cols-[minmax(260px,1fr)] md:grid-flow-col md:gap-4">
            {columns.map((e) => {
              const list = appointments.filter((a) => a.employee_id === e.id);
              return (
                <section key={e.id} aria-label={e.name} className="grid content-start gap-2">
                  <h2 className="flex items-center gap-2 text-sm font-medium">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: e.color }} aria-hidden />
                    {e.name}
                    <span className="text-xs font-normal text-muted-foreground">{list.filter((a) => a.status !== "cancelled").length}</span>
                  </h2>
                  {list.length ? (
                    list.map((a) => (
                      <AppointmentCard
                        key={a.id}
                        a={a}
                        employees={employees}
                        timeZone={tz}
                        currency={ctx.tenant.currency}
                        canManage={manageAll || a.employee_id === ownEmployee?.id}
                        canCharge={canCharge}
                      />
                    ))
                  ) : (
                    <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">Sin turnos</p>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}

      {viewAll && (waitlist.data ?? []).length ? (
        <Card>
          <CardHeader>
            <CardTitle>Lista de espera</CardTitle>
            <CardDescription>Clientes que pidieron un lugar para este día. Contactalos si se libera un horario.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {(waitlist.data ?? []).map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{w.full_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {w.phone} · {serviceName.get(w.service_id) ?? "Servicio"} {w.status === "contacted" ? "· contactado" : ""}
                    </p>
                  </div>
                  {manageAll ? <WaitlistActions id={w.id} /> : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
