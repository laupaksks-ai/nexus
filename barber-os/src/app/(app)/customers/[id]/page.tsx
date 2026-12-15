import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { uuidSchema } from "@/lib/validation/schemas";
import { STATUS_LABELS } from "@/lib/appointments";
import { ArchiveCustomerButton, CustomerForm, type CustomerDetail } from "@/modules/customers/customer-form";

export const metadata: Metadata = { title: "Cliente" };

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ctx = await requireTenant();
  const [{ data: customer, error }, { data: stats }, { data: history }, { data: emps }] = await Promise.all([
    ctx.supabase
      .from("customers")
      .select("id, full_name, phone, email, birthday, notes, preferences, preferred_employee_id, marketing_consent, marketing_consent_at, consent_source, source, archived_at, created_at")
      .eq("tenant_id", ctx.tenant.id)
      .eq("id", id)
      .maybeSingle(),
    ctx.supabase.from("customer_stats").select("visits, last_visit, next_visit, cancellations, no_shows, total_spent, usual_employee_id").eq("id", id).maybeSingle(),
    ctx.supabase.from("appointments").select("id, starts_at, status, price, cancel_reason, services(name), employees(display_name)").eq("tenant_id", ctx.tenant.id).eq("customer_id", id).order("starts_at", { ascending: false }).limit(50),
    ctx.supabase.from("employees").select("id, display_name").eq("tenant_id", ctx.tenant.id).order("display_name"),
  ]);
  if (error) throw error;
  if (!customer) notFound();
  const tz = ctx.tenant.timezone;
  const employees = (emps ?? []).map((e) => ({ id: e.id, name: e.display_name }));
  const usual = employees.find((e) => e.id === stats?.usual_employee_id)?.name;
  const manage = can(ctx.role, "customers:manage");
  type H = { id: string; starts_at: string; status: keyof typeof STATUS_LABELS; price: number; cancel_reason: string | null; services: { name: string } | null; employees: { display_name: string } | null };

  return (
    <div className="space-y-6">
      <Link href="/customers" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Clientes
      </Link>
      <PageHeader
        title={customer.full_name}
        description={`${formatPhone(customer.phone)} · cliente desde ${formatDate(customer.created_at, tz)}`}
        actions={manage ? <ArchiveCustomerButton id={customer.id} archived={Boolean(customer.archived_at)} /> : null}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Visitas" value={String(stats?.visits ?? 0)} hint={stats?.last_visit ? `Última: ${formatDate(stats.last_visit, tz)}` : "Sin visitas completadas"} />
        <StatCard label="Próximo turno" value={stats?.next_visit ? formatDateTime(stats.next_visit, tz) : "—"} />
        <StatCard label="Cancelaciones / ausencias" value={`${stats?.cancellations ?? 0} / ${stats?.no_shows ?? 0}`} />
        {can(ctx.role, "finance:view") ? (
          <StatCard label="Total gastado" value={formatMoney(stats?.total_spent ?? 0, ctx.tenant.currency)} hint={usual ? `Suele atenderse con ${usual}` : undefined} />
        ) : (
          <StatCard label="Barbero habitual" value={usual ?? "—"} />
        )}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Ficha</CardTitle>
          </CardHeader>
          <CardContent>
            <CustomerForm customer={customer as CustomerDetail} employees={employees} readOnly={!manage} />
            <p className="mt-4 text-xs text-muted-foreground">
              {customer.marketing_consent && customer.marketing_consent_at
                ? `Consentimiento de marketing otorgado el ${formatDate(customer.marketing_consent_at, tz)} (${customer.consent_source === "booking_form" ? "formulario de reserva" : "en persona"}).`
                : "Sin consentimiento de marketing."}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Historial</CardTitle>
          </CardHeader>
          <CardContent>
            {(history ?? []).length ? (
              <ul className="divide-y divide-border">
                {((history ?? []) as unknown as H[]).map((h) => (
                  <li key={h.id} className="flex items-center gap-3 py-2 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{h.services?.name ?? "Servicio"}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(h.starts_at, tz)} · {h.employees?.display_name}
                        {h.cancel_reason ? ` · ${h.cancel_reason}` : ""}
                      </p>
                    </div>
                    <Badge variant={h.status === "completed" ? "success" : h.status === "cancelled" || h.status === "no_show" ? "secondary" : "info"}>{STATUS_LABELS[h.status]}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Todavía no tiene turnos.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
