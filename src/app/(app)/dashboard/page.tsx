import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, CheckCircle2, Circle, Clock, CreditCard, Users } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { SUBSCRIPTION_STATUS_LABELS } from "@/types/domain";

export const metadata: Metadata = { title: "Inicio" };

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const ctx = await requireTenant("dashboard:read");
  const sp = await searchParams;
  const { supabase, tenant, role, subscription: sub } = ctx;

  // Datos reales del negocio para la puesta en marcha.
  const [{ count: members }, { data: t }] = await Promise.all([
    supabase.from("tenant_members").select("user_id", { count: "exact", head: true }).eq("tenant_id", tenant.id).eq("status", "active"),
    supabase.from("tenants").select("phone, address, receipt_terms").eq("id", tenant.id).single(),
  ]);
  const daysLeft = sub?.daysLeft ?? 0;
  const firstName = ctx.profile?.full_name?.split(" ")[0];
  const canManage = can(role, "settings:manage");

  const steps = [
    { done: Boolean(t?.phone && t?.address), label: "Completá teléfono y dirección del negocio", hint: "Salen en los comprobantes.", href: "/settings", show: canManage },
    { done: Boolean(t?.receipt_terms), label: "Escribí las condiciones del comprobante de recepción", hint: "Plazos de retiro, responsabilidad por datos, garantía.", href: "/settings", show: canManage },
    { done: (members ?? 0) > 1, label: "Invitá a tu equipo", hint: "Técnicos, recepción o contador, cada uno con sus permisos.", href: "/settings/members", show: can(role, "members:manage") },
  ].filter((s) => s.show);

  return (
    <>
      {sp.denied ? (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm">
          No tenés permisos para abrir esa sección con tu rol ({ROLE_LABELS[role]}).
        </p>
      ) : null}
      <PageHeader eyebrow={tenant.name} title={firstName ? `Hola, ${firstName}` : "Inicio"} description="Resumen de tu negocio en NEXUS REPAIR." />

      <div className="grid gap-4 sm:grid-cols-3 stagger">
        <StatCard
          label="Suscripción"
          value={sub ? SUBSCRIPTION_STATUS_LABELS[sub.status] : "Sin plan"}
          hint={sub ? `Plan ${sub.planName}` : undefined}
          icon={CreditCard}
          href="/settings/subscription"
          tone={ctx.access === "full" ? "default" : "danger"}
        />
        <StatCard
          label={sub?.status === "trialing" ? "Días de prueba" : "Acceso hasta"}
          value={sub ? (sub.status === "trialing" ? String(daysLeft) : formatDate(sub.accessUntil)) : "—"}
          hint={sub ? `Hasta el ${formatDate(sub.accessUntil)}` : undefined}
          icon={Clock}
          tone={sub?.status === "trialing" && daysLeft <= 2 ? "warning" : "default"}
        />
        <StatCard label="Equipo" value={String(members ?? 0)} hint={`Tu rol: ${ROLE_LABELS[role]}`} icon={Users} href="/settings/members" />
      </div>

      {steps.length ? (
        <Card className="mt-6">
          <CardHeader>
            <div>
              <CardTitle>Puesta en marcha</CardTitle>
              <CardDescription>
                {steps.filter((s) => s.done).length} de {steps.length} pasos completos.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {steps.map((s) => (
                <li key={s.label}>
                  <Link href={s.href} className="group flex items-center gap-3 py-3 text-sm">
                    {s.done ? <CheckCircle2 className="size-5 shrink-0 text-success" /> : <Circle className="size-5 shrink-0 text-muted-foreground" />}
                    <span className="min-w-0 flex-1">
                      <span className={s.done ? "text-muted-foreground line-through" : "font-medium"}>{s.label}</span>
                      <span className="block text-xs text-muted-foreground">{s.hint}</span>
                    </span>
                    <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
