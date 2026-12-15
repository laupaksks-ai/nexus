import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { publicEnv } from "@/lib/env";
import { formatDateTime } from "@/lib/format";
import { TIME_OFF_KINDS, readBookingSettings } from "@/lib/validation/booking";
import { BookingSettingsForm, CopyLink } from "@/modules/booking/settings-form";
import { DeleteTimeOffButton, TimeOffForm } from "@/modules/staff/employee-forms";

export const metadata: Metadata = { title: "Reservas" };

export default async function BookingSettingsPage() {
  const ctx = await requireTenant();
  const tz = ctx.tenant.timezone;
  const [{ data: tenant, error }, { data: closures }] = await Promise.all([
    ctx.supabase.from("tenants").select("booking_settings").eq("id", ctx.tenant.id).single(),
    ctx.supabase.from("time_off").select("id, kind, starts_at, ends_at, reason").eq("tenant_id", ctx.tenant.id).is("employee_id", null).gte("ends_at", new Date().toISOString()).order("starts_at"),
  ]);
  if (error) throw error;
  const url = `${publicEnv().NEXT_PUBLIC_APP_URL}/b/${ctx.tenant.slug}`;
  const manageSchedule = can(ctx.role, "schedule:manage");

  return (
    <div className="grid max-w-4xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Tu página de reservas</CardTitle>
          <CardDescription>Compartila en Instagram, WhatsApp o Google. Tus clientes reservan sin crear cuenta.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          <CopyLink url={url} />
          <Link href={`/b/${ctx.tenant.slug}`} target="_blank" className="inline-flex items-center gap-1 text-sm text-silver hover:underline">
            Abrir página <ExternalLink className="size-3.5" />
          </Link>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Reglas de reserva</CardTitle>
          <CardDescription>Se aplican en la base de datos para reservas online y en la agenda interna.</CardDescription>
        </CardHeader>
        <CardContent>
          <BookingSettingsForm settings={readBookingSettings(tenant.booking_settings)} readOnly={!can(ctx.role, "tenant:update")} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Feriados y cierres</CardTitle>
          <CardDescription>Bloquean la agenda de toda la barbería.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          {(closures ?? []).length ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {(closures ?? []).map((t) => (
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
            <p className="text-sm text-muted-foreground">No hay cierres programados.</p>
          )}
          {manageSchedule ? <TimeOffForm employeeId={null} today={todayIn(tz)} /> : null}
        </CardContent>
      </Card>
    </div>
  );
}
