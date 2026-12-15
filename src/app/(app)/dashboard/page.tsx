import Link from "next/link";
import type { Metadata } from "next";
import { z } from "zod";
import {
  AlarmClock,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Circle,
  Clock,
  CreditCard,
  PackageCheck,
  ShieldAlert,
  ShieldCheck,
  UsersRound,
  Wallet,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { REPAIR_STATUSES, STATUS_LABELS } from "@/modules/repairs/status";
import { SUBSCRIPTION_STATUS_LABELS } from "@/types/domain";

export const metadata: Metadata = { title: "Inicio" };

const num = z.coerce.number();
/** Forma de `dashboard_summary` (jsonb): se valida en vez de confiar en un cast. */
const summarySchema = z.object({
  open: num,
  by_status: z.record(z.string(), num),
  ready: num,
  overdue: num,
  received_today: num,
  delivered_today: num,
  received_month: num,
  delivered_month: num,
  low_stock: num,
  warranties_expiring: num,
  open_claims: num,
  customers: num,
  new_customers_month: num,
  finance: z
    .object({
      revenue: num,
      repairs_delivered: num,
      materials_cost: num,
      operating_expenses: num,
      estimated_profit: num,
      collected: num,
      receivable: num,
      collected_today: num,
    })
    .nullable(),
});

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const ctx = await requireTenant("dashboard:read");
  const sp = await searchParams;
  const { supabase, tenant, role, subscription: sub } = ctx;

  const [{ count: members }, { data: t }, summaryRes] = await Promise.all([
    supabase.from("tenant_members").select("user_id", { count: "exact", head: true }).eq("tenant_id", tenant.id).eq("status", "active"),
    supabase.from("tenants").select("phone, address, receipt_terms").eq("id", tenant.id).single(),
    supabase.rpc("dashboard_summary", { p_tenant: tenant.id }),
  ]);
  if (summaryRes.error) throw summaryRes.error;
  const s = summarySchema.parse(summaryRes.data);

  const daysLeft = sub?.daysLeft ?? 0;
  const firstName = ctx.profile?.full_name?.split(" ")[0];
  const canManage = can(role, "settings:manage");
  const canWarranties = can(role, "warranties:read");
  const canRepairsWrite = can(role, "repairs:write") && ctx.access === "full";

  const steps = [
    { done: Boolean(t?.phone && t?.address), label: "Completá teléfono y dirección del negocio", hint: "Salen en los comprobantes.", href: "/settings", show: canManage },
    { done: Boolean(t?.receipt_terms), label: "Escribí las condiciones del comprobante de recepción", hint: "Plazos de retiro, responsabilidad por datos, garantía.", href: "/settings", show: canManage },
    { done: (members ?? 0) > 1, label: "Invitá a tu equipo", hint: "Técnicos, recepción o contador, cada uno con sus permisos.", href: "/settings/members", show: can(role, "members:manage") },
    { done: s.customers > 0 || s.received_month > 0, label: "Recibí tu primer equipo", hint: "Cargá cliente, equipo y falla; se genera el comprobante.", href: "/repairs/new", show: canRepairsWrite },
  ].filter((x) => x.show);
  const pendingSteps = steps.filter((x) => !x.done).length;

  const pipeline = REPAIR_STATUSES.filter((st) => st !== "delivered" && st !== "canceled").map((st) => ({ status: st, count: s.by_status[st] ?? 0 }));
  const maxCount = Math.max(1, ...pipeline.map((p) => p.count));

  const alerts = [
    { show: s.overdue > 0, label: `${s.overdue} ${s.overdue === 1 ? "orden atrasada" : "órdenes atrasadas"}`, hint: "Pasó la fecha prometida y todavía no están listas.", href: "/repairs?status=overdue", icon: AlarmClock },
    { show: s.ready > 0, label: `${s.ready} ${s.ready === 1 ? "equipo listo" : "equipos listos"} para retirar`, hint: "Avisale al cliente.", href: "/repairs?status=ready", icon: PackageCheck },
    { show: s.low_stock > 0, label: `${s.low_stock} ${s.low_stock === 1 ? "producto" : "productos"} con stock bajo`, hint: "En el mínimo o por debajo.", href: "/inventory?view=low", icon: Boxes },
    { show: canWarranties && s.open_claims > 0, label: `${s.open_claims} ${s.open_claims === 1 ? "reclamo" : "reclamos"} de garantía abiertos`, hint: "Esperan resolución.", href: "/warranties?view=claimed", icon: ShieldAlert },
    { show: canWarranties && s.warranties_expiring > 0, label: `${s.warranties_expiring} ${s.warranties_expiring === 1 ? "garantía vence" : "garantías vencen"} en 7 días`, hint: "Por si el cliente necesita revisión.", href: "/warranties?view=expiring", icon: ShieldCheck },
  ].filter((a) => a.show);

  return (
    <>
      {sp.denied ? (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm">
          No tenés permisos para abrir esa sección con tu rol ({ROLE_LABELS[role]}).
        </p>
      ) : null}
      <PageHeader eyebrow={tenant.name} title={firstName ? `Hola, ${firstName}` : "Inicio"} description="Así está tu taller hoy." />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 stagger">
        <StatCard label="En curso" value={formatNumber(s.open)} hint={`${s.received_today} recibidas hoy`} icon={Wrench} href="/repairs" accent />
        <StatCard label="Listas para retirar" value={formatNumber(s.ready)} hint={`${s.delivered_today} entregadas hoy`} icon={PackageCheck} href="/repairs?status=ready" tone={s.ready > 0 ? "success" : "default"} />
        <StatCard label="Atrasadas" value={formatNumber(s.overdue)} hint="Fecha prometida vencida" icon={AlarmClock} href="/repairs?status=overdue" tone={s.overdue > 0 ? "danger" : "default"} />
        <StatCard label="Clientes" value={formatNumber(s.customers)} hint={`${s.new_customers_month} nuevos este mes`} icon={UsersRound} href="/customers" />
      </div>

      {s.finance ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4 stagger">
          <StatCard label="Cobrado hoy" value={formatMoney(s.finance.collected_today)} icon={Wallet} />
          <StatCard label="Cobrado en el mes" value={formatMoney(s.finance.collected)} hint="Pagos registrados, sin anulados" icon={Wallet} />
          <StatCard label="Facturado en el mes" value={formatMoney(s.finance.revenue)} hint={`${s.finance.repairs_delivered} reparaciones entregadas`} icon={CreditCard} />
          <StatCard
            label="Saldo a cobrar"
            value={formatMoney(s.finance.receivable)}
            hint="Equipos entregados con deuda"
            icon={CreditCard}
            tone={s.finance.receivable > 0 ? "warning" : "default"}
          />
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Taller por estado</CardTitle>
              <CardDescription>
                Este mes: {s.received_month} recibidas · {s.delivered_month} entregadas.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {s.open === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No hay órdenes en curso.{" "}
                {canRepairsWrite ? (
                  <Link href="/repairs/new" className="text-brand underline-offset-4 hover:underline">
                    Recibir un equipo
                  </Link>
                ) : null}
              </p>
            ) : (
              <ul className="space-y-2">
                {pipeline.map((p) => (
                  <li key={p.status}>
                    <Link href={`/repairs?status=${p.status}`} className="group grid grid-cols-[9rem_1fr_2.5rem] items-center gap-3 rounded-md px-1 py-1 text-sm hover:bg-muted/40">
                      <span className="truncate text-muted-foreground group-hover:text-foreground">{STATUS_LABELS[p.status]}</span>
                      <span className="h-2 overflow-hidden rounded-full bg-muted">
                        <span className="block h-full rounded-full bg-primary" style={{ width: `${(p.count / maxCount) * 100}%` }} />
                      </span>
                      <span className="text-right font-medium tabular">{p.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Para atender</CardTitle>
              <CardDescription>{alerts.length ? "Lo que necesita acción." : "Nada pendiente por ahora."}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {alerts.length ? (
              <ul className="divide-y divide-border">
                {alerts.map((a) => (
                  <li key={a.href}>
                    <Link href={a.href} className="group flex items-center gap-3 py-3 text-sm">
                      <a.icon className="size-5 shrink-0 text-brand" />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{a.label}</span>
                        <span className="block text-xs text-muted-foreground">{a.hint}</span>
                      </span>
                      <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <CheckCircle2 className="size-5 text-success" /> Todo al día.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {steps.length && pendingSteps > 0 ? (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Puesta en marcha</CardTitle>
                <CardDescription>
                  {steps.length - pendingSteps} de {steps.length} pasos completos.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border">
                {steps.map((x) => (
                  <li key={x.label}>
                    <Link href={x.href} className="group flex items-center gap-3 py-3 text-sm">
                      {x.done ? <CheckCircle2 className="size-5 shrink-0 text-success" /> : <Circle className="size-5 shrink-0 text-muted-foreground" />}
                      <span className="min-w-0 flex-1">
                        <span className={x.done ? "text-muted-foreground line-through" : "font-medium"}>{x.label}</span>
                        <span className="block text-xs text-muted-foreground">{x.hint}</span>
                      </span>
                      <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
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
            hint={sub ? `Hasta el ${formatDate(sub.accessUntil)} · equipo de ${members ?? 0}` : undefined}
            icon={Clock}
            tone={sub?.status === "trialing" && daysLeft <= 2 ? "warning" : "default"}
          />
        </div>
      </div>
    </>
  );
}
