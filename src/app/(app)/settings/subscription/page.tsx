import type { Metadata } from "next";
import { Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SUBSCRIPTION_STATUS_LABELS } from "@/types/domain";

export const metadata: Metadata = { title: "Suscripción" };

const LIMIT_LABELS: Record<string, string> = {
  max_users: "Usuarios",
  max_repairs_month: "Reparaciones por mes",
  storage_mb: "Almacenamiento",
  ai_queries_month: "Consultas de Nexus AI por mes",
  max_automations: "Automatizaciones activas",
};

const FEATURE_LABELS: Record<string, string> = {
  repairs: "Reparaciones y comprobantes",
  customers: "Clientes (CRM)",
  inventory: "Inventario",
  finance: "Finanzas y caja",
  warranties: "Garantías",
  portal: "Portal del cliente",
  automations: "Automatizaciones",
  whatsapp: "WhatsApp Business",
  ai: "Nexus AI",
  marketing: "Marketing y fidelización",
  reports: "Reportes avanzados",
  audit: "Auditoría extendida",
};

function limitValue(key: string, v: number | null | undefined) {
  if (v === null || v === undefined) return "Ilimitado";
  if (key === "storage_mb") return v >= 1024 ? `${Math.round(v / 1024)} GB` : `${v} MB`;
  return String(v);
}

export default async function SubscriptionPage() {
  const ctx = await requireTenant();
  const { supabase, subscription: sub } = ctx;
  const { data: plans } = await supabase
    .from("subscription_plans")
    .select("id, code, name, description, price, currency, limits, features")
    .eq("is_active", true)
    .eq("is_public", true)
    .order("sort_order");

  const daysLeft = sub?.daysLeft ?? 0;

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Tu plan</CardTitle>
            <CardDescription>
              {sub
                ? sub.status === "trialing"
                  ? daysLeft > 0
                    ? `Prueba gratuita del plan ${sub.planName}: te quedan ${daysLeft} día${daysLeft === 1 ? "" : "s"} (hasta el ${formatDate(sub.accessUntil, "long")}).`
                    : `La prueba gratuita terminó el ${formatDate(sub.accessUntil, "long")}.`
                  : `Plan ${sub.planName}. Acceso completo hasta el ${formatDate(sub.accessUntil, "long")}.`
                : "Este negocio no tiene una suscripción registrada."}
            </CardDescription>
          </div>
          {sub ? <Badge variant={ctx.access === "full" ? "default" : "destructive"}>{SUBSCRIPTION_STATUS_LABELS[sub.status]}</Badge> : null}
        </CardHeader>
        <CardContent className="grid gap-4">
          {ctx.access !== "full" ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">
              Tu acceso está en <strong>solo lectura</strong>: podés consultar toda tu información, pero no registrar cambios hasta renovar la suscripción.
            </p>
          ) : null}
          {sub ? (
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {Object.keys(LIMIT_LABELS).map((k) => (
                <div key={k} className="rounded-lg border border-border bg-background/40 p-3">
                  <dt className="text-xs text-muted-foreground">{LIMIT_LABELS[k]}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular">{limitValue(k, sub.limits[k])}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          <p className="text-xs text-muted-foreground">
            La contratación en línea con Mercado Pago todavía no está habilitada en esta instalación. Cuando lo esté, vas a poder elegir el plan y pagar desde
            esta pantalla; la suscripción solo se activa cuando el servidor confirma el pago con Mercado Pago.
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {(plans ?? []).map((p) => {
          const current = sub?.planCode === p.code;
          const limits = (p.limits ?? {}) as Record<string, number | null>;
          return (
            <Card key={p.id} className={cn(current && "border-primary/50 glow-primary")}>
              <CardHeader>
                <div>
                  <CardTitle>{p.name}</CardTitle>
                  <CardDescription>{p.description}</CardDescription>
                </div>
                {current ? <Badge>Actual</Badge> : null}
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                <p className="text-2xl font-semibold tabular">
                  {Number(p.price) > 0 ? (
                    <>
                      {formatMoney(Number(p.price), p.currency)} <span className="text-sm font-normal text-muted-foreground">/ mes</span>
                    </>
                  ) : (
                    <span className="text-base font-normal text-muted-foreground">Precio a definir</span>
                  )}
                </p>
                <ul className="grid gap-1.5">
                  {Object.keys(LIMIT_LABELS).map((k) => (
                    <li key={k} className="flex justify-between gap-3">
                      <span className="text-muted-foreground">{LIMIT_LABELS[k]}</span>
                      <span className="tabular">{limitValue(k, limits[k])}</span>
                    </li>
                  ))}
                </ul>
                <ul className="grid gap-1 border-t border-border pt-3">
                  {((p.features ?? []) as string[]).map((f) => (
                    <li key={f} className="flex items-center gap-2 text-muted-foreground">
                      <Check className="size-3.5 text-primary" /> {FEATURE_LABELS[f] ?? f}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
