import type { Metadata } from "next";
import { Check, CreditCard, Info, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { PLAN_LABELS, SELF_SERVICE_PLANS, USAGE_LABELS } from "@/lib/plans";
import { cn } from "@/lib/utils";
import { isMercadoPagoConfigured } from "@/server/billing/mercadopago";
import { listPlans, orgUsage } from "@/server/plans";
import { CancelSubscriptionButton, CheckoutButton, RefreshBillingButton } from "@/modules/billing/plan-actions";
import type { Plan, PlanTier, SubscriptionStatus } from "@/types/domain";

export const metadata: Metadata = { title: "Plan y facturación" };

const STATUS: Record<SubscriptionStatus, { label: string; variant: "success" | "warning" | "destructive" | "secondary" }> = {
  active: { label: "Activa", variant: "success" },
  pending: { label: "Pendiente", variant: "warning" },
  paused: { label: "Pausada", variant: "warning" },
  past_due: { label: "Pago vencido", variant: "destructive" },
  cancelled: { label: "Cancelada", variant: "secondary" },
};

const FEATURES: { key: string; label: string }[] = [
  { key: "opportunities", label: "Detector de oportunidades" },
  { key: "predictions", label: "Predicciones y liquidez" },
  { key: "export", label: "Exportación CSV" },
  { key: "audit_log", label: "Registro de auditoría" },
];

export default async function BillingPage({ searchParams }: PageProps<"/settings/billing">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const [plans, usage, { data: sub }] = await Promise.all([
    listPlans(ctx),
    orgUsage(ctx),
    ctx.supabase.from("subscriptions").select("plan, status, provider, provider_subscription_id, pending_plan, pending_since, current_period_end").eq("org_id", ctx.org.id).maybeSingle(),
  ]);
  const isOwner = can(ctx.role, "billing:manage");
  const configured = isMercadoPagoConfigured();
  const effective = plans.find((p) => p.id === ctx.plan);
  const status = (sub?.status ?? "active") as SubscriptionStatus;
  const returning = sp.checkout === "return";

  const checkoutDisabledReason = !isOwner
    ? "Solo el propietario puede cambiar el plan."
    : ctx.org.is_demo
      ? "La empresa de demostración no puede contratar planes."
      : !configured
        ? "Pagos no configurados en este servidor."
        : undefined;

  return (
    <div className="grid gap-4">
      {!configured ? (
        <Card className="border-warning/40 bg-warning/5">
          <CardContent className="flex gap-3 py-4 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-warning" />
            <div>
              <p className="font-medium">Los pagos con Mercado Pago no están configurados.</p>
              <p className="mt-1 text-muted-foreground">
                Para habilitar la contratación definí <code className="font-mono text-xs">MERCADOPAGO_ACCESS_TOKEN</code>,{" "}
                <code className="font-mono text-xs">MERCADOPAGO_WEBHOOK_SECRET</code> y <code className="font-mono text-xs">SUPABASE_SERVICE_ROLE_KEY</code> en el servidor (ver README). Mientras
                tanto no se puede cambiar de plan: NEXUS nunca simula pagos.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="size-4 text-primary" /> Plan actual
              </CardTitle>
              <CardDescription>{ctx.org.name}</CardDescription>
            </div>
            <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            <p className="text-3xl font-semibold tracking-tight">{effective?.name ?? PLAN_LABELS[ctx.plan]}</p>
            {sub && sub.plan !== ctx.plan ? (
              <p className="text-muted-foreground">
                Contratado: {PLAN_LABELS[sub.plan as PlanTier]}. Mientras la suscripción no esté activa se aplican los límites del plan Free.
              </p>
            ) : null}
            {sub?.current_period_end ? <p className="text-muted-foreground">Próximo cobro: {formatDate(sub.current_period_end)}</p> : null}
            {sub?.provider === "mercadopago" && sub.provider_subscription_id ? <p className="text-muted-foreground">Cobro automático con Mercado Pago.</p> : null}
            {sub?.pending_plan ? (
              <div className="rounded-lg border border-warning/40 bg-warning/5 p-3">
                <p className="font-medium">Pago pendiente: plan {PLAN_LABELS[sub.pending_plan as PlanTier]}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  El plan se activa solo cuando Mercado Pago confirma la suscripción. Si ya pagaste, verificá el estado.
                </p>
                {isOwner && configured ? (
                  <div className="mt-2">
                    <RefreshBillingButton auto={returning} />
                  </div>
                ) : null}
              </div>
            ) : returning && isOwner && configured ? (
              <RefreshBillingButton auto />
            ) : null}
            {isOwner && configured && sub?.provider_subscription_id ? (
              <div>
                <CancelSubscriptionButton />
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Uso del plan</CardTitle>
              <CardDescription>Los contadores mensuales se reinician el día 1. La empresa de demostración no consume límites de registros.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            {usage.map((u) => {
              const pct = u.max_value ? Math.min(100, (u.used / u.max_value) * 100) : 0;
              return (
                <div key={u.metric} className="grid gap-1.5">
                  <div className="flex items-baseline justify-between text-sm">
                    <span>{USAGE_LABELS[u.metric] ?? u.metric}</span>
                    <span className="tabular text-muted-foreground">
                      {formatNumber(u.used)} / {u.max_value === null ? "Ilimitado" : formatNumber(u.max_value)}
                    </span>
                  </div>
                  <Progress value={u.max_value === null ? 0 : pct} indicatorClassName={cn(pct >= 90 && "bg-none bg-destructive", pct >= 75 && pct < 90 && "bg-none bg-warning")} />
                </div>
              );
            })}
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((p) => (
          <PlanCard key={p.id} plan={p} current={p.id === ctx.plan} disabledReason={checkoutDisabledReason} hasPaid={Boolean(sub?.provider_subscription_id)} />
        ))}
      </section>
      <p className="text-xs text-muted-foreground">Precios mensuales en pesos argentinos, configurables en la tabla de planes. El cobro lo procesa Mercado Pago; NEXUS no almacena datos de tarjetas.</p>
    </div>
  );
}

function PlanCard({ plan, current, disabledReason, hasPaid }: { plan: Plan; current: boolean; disabledReason?: string; hasPaid: boolean }) {
  const limits: [string, number | null][] = [
    ["Usuarios", plan.max_users],
    ["Registros", plan.max_records],
    ["Consultas IA / mes", plan.max_ai_requests_month],
    ["Informes / mes", plan.max_reports_month],
    ["Empresas", plan.max_organizations],
  ];
  const selfService = SELF_SERVICE_PLANS.includes(plan.id);
  return (
    <Card className={cn("relative", current && "glow-primary border-primary/50")}>
      <CardHeader>
        <div>
          <CardTitle>{plan.name}</CardTitle>
          <CardDescription>{plan.description}</CardDescription>
        </div>
        {current ? <Badge>Actual</Badge> : null}
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <p className="text-2xl font-semibold tracking-tight">
          {plan.id === "enterprise" ? "A medida" : plan.price_monthly_ars === 0 ? "Gratis" : formatMoney(plan.price_monthly_ars, "ARS")}
          {plan.price_monthly_ars > 0 ? <span className="text-sm font-normal text-muted-foreground"> /mes</span> : null}
        </p>
        <ul className="grid gap-1.5 text-sm">
          {limits.map(([label, v]) => (
            <li key={label} className="flex justify-between gap-2">
              <span className="text-muted-foreground">{label}</span>
              <span className="tabular">{v === null ? "Ilimitado" : formatNumber(v)}</span>
            </li>
          ))}
        </ul>
        <ul className="grid gap-1.5 text-sm">
          {FEATURES.map((f) => (
            <li key={f.key} className={cn("flex items-center gap-2", !plan.features?.[f.key] && "text-muted-foreground line-through decoration-muted-foreground/40")}>
              {plan.features?.[f.key] ? <Check className="size-3.5 text-success" /> : <Minus className="size-3.5" />}
              {f.label}
            </li>
          ))}
        </ul>
        <div className="mt-auto">
          {current ? (
            <p className="text-center text-sm text-muted-foreground">Es tu plan actual</p>
          ) : selfService ? (
            <>
              <CheckoutButton plan={plan.id} label={`Contratar ${plan.name}`} disabled={Boolean(disabledReason)} />
              {disabledReason ? <p className="mt-2 text-center text-xs text-muted-foreground">{disabledReason}</p> : null}
            </>
          ) : plan.id === "free" ? (
            <p className="text-center text-xs text-muted-foreground">{hasPaid ? "Para volver a Free, cancelá tu suscripción." : "Plan base sin costo."}</p>
          ) : (
            <p className="text-center text-xs text-muted-foreground">Plan comercial a medida: lo activa el equipo de NEXUS tras un acuerdo.</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
