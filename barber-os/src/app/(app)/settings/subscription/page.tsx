import type { Metadata } from "next";
import { Check, CreditCard } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatMoney } from "@/lib/format";
import { getActivePlans } from "@/server/plans";
import type { SubscriptionStatus } from "@/types/domain";

export const metadata: Metadata = { title: "Suscripción" };

const STATUS: Record<SubscriptionStatus, { label: string; variant: "info" | "success" | "warning" | "destructive" | "secondary" }> = {
  trial: { label: "Prueba gratuita", variant: "info" },
  active: { label: "Activa", variant: "success" },
  past_due: { label: "Pago pendiente", variant: "warning" },
  suspended: { label: "Suspendida", variant: "destructive" },
  cancelled: { label: "Cancelada", variant: "secondary" },
};

export default async function SubscriptionPage() {
  const ctx = await requireTenant("billing:view");
  const [plans, { data: sub, error }] = await Promise.all([
    getActivePlans(),
    ctx.supabase.from("subscriptions").select("status, trial_ends_at, current_period_end, cancel_at_period_end, plans(code, name, price, currency)").eq("tenant_id", ctx.tenant.id).maybeSingle(),
  ]);
  if (error) throw error;
  const tz = ctx.tenant.timezone;
  const status = (sub?.status ?? "trial") as SubscriptionStatus;
  const plan = sub?.plans as unknown as { code: string; name: string; price: number; currency: string } | null;

  return (
    <div className="grid max-w-4xl gap-6">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>Plan {plan?.name ?? "—"}</CardTitle>
            <CardDescription>
              {status === "trial" && sub?.trial_ends_at ? `La prueba gratuita termina el ${formatDate(sub.trial_ends_at, tz, { day: "numeric", month: "long", year: "numeric" })}.` : null}
              {status === "active" && sub?.current_period_end ? `Próxima renovación: ${formatDate(sub.current_period_end, tz)}.` : null}
              {status === "suspended" || status === "cancelled" ? "Tus datos se conservan y la cuenta puede reactivarse." : null}
            </CardDescription>
          </div>
          <Badge variant={STATUS[status].variant}>{STATUS[status].label}</Badge>
        </CardHeader>
        <CardContent>
          <div className="flex items-start gap-3 rounded-xl border border-border bg-secondary/40 p-4 text-sm">
            <CreditCard className="mt-0.5 size-4 shrink-0 text-silver" />
            <p className="text-muted-foreground">
              El pago de la suscripción con Mercado Pago todavía no está habilitado. Durante la prueba gratuita no se realiza ningún cobro; te vamos a avisar antes de que
              termine para que elijas tu plan.
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => (
          <Card key={p.id} className={p.code === plan?.code ? "ring-silver border-silver/30" : undefined}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                {p.name}
                {p.code === plan?.code ? <Badge>Tu plan</Badge> : null}
              </CardTitle>
              <p className="text-2xl font-semibold tabular">
                {formatMoney(p.price, p.currency)}
                <span className="text-sm font-normal text-muted-foreground"> /mes</span>
              </p>
            </CardHeader>
            <CardContent>
              <ul className="space-y-1.5 text-sm">
                {p.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-silver" />
                    {f}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
