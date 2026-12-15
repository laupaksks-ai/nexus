import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { WEEKDAY_LABELS, todayIn } from "@/lib/dates";
import { formatDateTime } from "@/lib/format";
import { TIME_OFF_KINDS } from "@/lib/validation/booking";
import { uuidSchema } from "@/lib/validation/schemas";
import { DeleteTimeOffButton, EmployeeForm, EmployeeServicesForm, TimeOffForm, WeeklyScheduleForm, type EmployeeRow } from "@/modules/staff/employee-forms";
import { getMemberOptions } from "@/server/staff";

export const metadata: Metadata = { title: "Barbero" };

export default async function EmployeePage({ params }: PageProps<"/team/[id]">) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireTenant();
  const { data: employee, error } = await ctx.supabase
    .from("employees")
    .select("id, display_name, phone, email, bio, color, commission_rate, user_id, active")
    .eq("tenant_id", ctx.tenant.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!employee) notFound();

  const manageEmployee = can(ctx.role, "employees:manage");
  const manageSchedule = can(ctx.role, "schedule:manage");
  const tz = ctx.tenant.timezone;
  const [{ data: services }, { data: links }, { data: hours }, { data: breaks }, { data: timeOff }, members] = await Promise.all([
    ctx.supabase.from("services").select("id, name, active").eq("tenant_id", ctx.tenant.id).order("name"),
    ctx.supabase.from("employee_services").select("service_id").eq("employee_id", id),
    ctx.supabase.from("working_hours").select("weekday, start_time, end_time").eq("employee_id", id).order("weekday").order("start_time"),
    ctx.supabase.from("breaks").select("weekday, start_time, end_time").eq("employee_id", id).order("weekday").order("start_time"),
    ctx.supabase.from("time_off").select("id, kind, starts_at, ends_at, reason").eq("employee_id", id).gte("ends_at", new Date().toISOString()).order("starts_at"),
    manageEmployee ? getMemberOptions(ctx, employee.user_id) : Promise.resolve([]),
  ]);
  const row: EmployeeRow = { ...employee, commission_rate: Number(employee.commission_rate) };

  return (
    <div className="space-y-6">
      <Link href="/team" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Equipo
      </Link>
      <PageHeader title={employee.display_name} description={employee.active ? "Activo" : "Inactivo: no recibe turnos nuevos."} />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Perfil</CardTitle>
            <CardDescription>La foto de perfil se habilita junto con el almacenamiento de archivos (pendiente).</CardDescription>
          </CardHeader>
          <CardContent>
            {manageEmployee ? (
              <EmployeeForm employee={row} members={members} />
            ) : (
              <dl className="grid gap-2 text-sm">
                <div>
                  <dt className="text-muted-foreground">Teléfono</dt>
                  <dd>{employee.phone ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Presentación</dt>
                  <dd>{employee.bio ?? "—"}</dd>
                </div>
              </dl>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Servicios que ofrece</CardTitle>
            <CardDescription>Solo se le asignan turnos de estos servicios.</CardDescription>
          </CardHeader>
          <CardContent>
            {manageEmployee ? (
              <EmployeeServicesForm employeeId={id} services={services ?? []} selected={(links ?? []).map((l) => l.service_id)} />
            ) : (
              <ul className="text-sm">
                {(services ?? [])
                  .filter((s) => (links ?? []).some((l) => l.service_id === s.id))
                  .map((s) => (
                    <li key={s.id}>{s.name}</li>
                  ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Horario semanal</CardTitle>
            <CardDescription>Los turnos online solo se ofrecen dentro de este horario y fuera de los descansos.</CardDescription>
          </CardHeader>
          <CardContent>
            {manageSchedule ? (
              <WeeklyScheduleForm employeeId={id} hours={hours ?? []} breaks={breaks ?? []} />
            ) : (
              <ul className="grid gap-1 text-sm">
                {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                  const h = (hours ?? []).filter((x) => x.weekday === d);
                  return (
                    <li key={d} className="flex justify-between">
                      <span>{WEEKDAY_LABELS[d]}</span>
                      <span className="text-muted-foreground">{h.length ? h.map((x) => `${x.start_time.slice(0, 5)}–${x.end_time.slice(0, 5)}`).join(", ") : "No trabaja"}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Vacaciones y ausencias</CardTitle>
            <CardDescription>Bloquean la agenda de este barbero. Los cierres de toda la barbería se cargan en Configuración → Reservas.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5">
            {(timeOff ?? []).length ? (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {(timeOff ?? []).map((t) => (
                  <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{TIME_OFF_KINDS[t.kind as keyof typeof TIME_OFF_KINDS] ?? t.kind}{t.reason ? ` · ${t.reason}` : ""}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(t.starts_at, tz)} → {formatDateTime(t.ends_at, tz)}
                      </p>
                    </div>
                    {manageSchedule ? <DeleteTimeOffButton id={t.id} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Sin ausencias programadas.</p>
            )}
            {manageSchedule ? <TimeOffForm employeeId={id} today={todayIn(tz)} /> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
