import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { PublicShell } from "@/components/layout/public-shell";
import { STATUS_LABELS, type AppointmentStatus } from "@/lib/appointments";
import { formatPhone } from "@/lib/phone";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatMoney } from "@/lib/format";
import { ManageAppointment } from "@/modules/booking/manage-appointment";

export const metadata: Metadata = { title: "Tu turno", robots: { index: false } };

interface PublicAppointment {
  tenant: { name: string; slug: string; address: string | null; phone: string | null; timezone: string; currency: string };
  service_id: string;
  service: string;
  employee_id: string;
  employee: string;
  customer: string;
  starts_at: string;
  status: AppointmentStatus;
  price: number;
  can_change: boolean;
}

export default async function ManageAppointmentPage({ params }: PageProps<"/b/[slug]/turno/[token]">) {
  const { slug, token } = await params;
  if (!/^[a-f0-9]{48}$/.test(token)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("public_appointment", { p_token: token });
  if (error) throw error;
  const a = data as PublicAppointment | null;
  if (!a || a.tenant.slug !== slug) notFound();
  const tz = a.tenant.timezone;
  const active = a.status === "pending" || a.status === "confirmed";

  return (
    <PublicShell name={a.tenant.name} subtitle={[a.tenant.address, a.tenant.phone ? formatPhone(a.tenant.phone) : null].filter(Boolean).join(" · ")}>
      <section className="grid gap-4 rounded-xl border border-border bg-card/60 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted-foreground">Hola {a.customer}, este es tu turno:</p>
            <p className="mt-1 text-lg font-semibold first-letter:uppercase">
              {formatDate(a.starts_at, tz, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hour12: false })}
            </p>
            <p className="text-sm text-muted-foreground">
              {a.service} con {a.employee} · {formatMoney(a.price, a.tenant.currency)}
            </p>
          </div>
          <Badge variant={active ? "info" : "secondary"}>{STATUS_LABELS[a.status]}</Badge>
        </div>
        {a.can_change ? (
          <ManageAppointment token={token} slug={slug} serviceId={a.service_id} employeeId={a.employee_id} timeZone={tz} />
        ) : active ? (
          <p className="text-sm text-muted-foreground">Ya no se puede modificar online. {a.tenant.phone ? `Comunicate al ${formatPhone(a.tenant.phone)}.` : "Comunicate con la barbería."}</p>
        ) : (
          <Link href={`/b/${slug}`} className="text-sm text-silver hover:underline">
            Reservar un nuevo turno
          </Link>
        )}
      </section>
    </PublicShell>
  );
}
