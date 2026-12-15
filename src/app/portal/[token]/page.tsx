import type { Metadata } from "next";
import { CircleCheck, Clock, Link2Off, MapPin, MessageCircle, Phone, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPast } from "@/lib/dates";
import { formatDateIn, formatDateTime, formatMoney } from "@/lib/format";
import { toWhatsAppNumber } from "@/lib/phone";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { STATUS_LABELS, STATUS_TONES, isRepairStatus, type RepairStatus } from "@/modules/repairs/status";

export const metadata: Metadata = {
  title: "Seguimiento de tu reparación",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const money = z.union([z.number(), z.string()]).nullable();
const portalSchema = z.object({
  business: z.object({ name: z.string(), phone: z.string().nullable(), email: z.string().nullable(), address: z.string().nullable(), timezone: z.string() }),
  customer_first_name: z.string(),
  order: z.object({
    number: z.string(),
    status: z.string().refine(isRepairStatus),
    received_at: z.string(),
    estimated_delivery_at: z.string().nullable(),
    delivered_at: z.string().nullable(),
    device: z.string(),
    reported_issue: z.string(),
    quoted_price: money,
    final_price: money,
    amount_paid: money,
    balance: money,
  }),
  history: z.array(z.object({ status: z.string(), at: z.string() })),
  warranty: z.object({ starts_at: z.string(), ends_at: z.string(), status: z.string(), conditions: z.string().nullable() }).nullable(),
  expires_at: z.string(),
});

/** Etapas que ve el cliente (agrupan los estados internos). */
const STAGES: { label: string; statuses: RepairStatus[] }[] = [
  { label: "Recibido", statuses: ["received"] },
  { label: "Diagnóstico", statuses: ["diagnosing", "quote_sent", "awaiting_approval"] },
  { label: "Reparación", statuses: ["awaiting_parts", "repairing", "testing"] },
  { label: "Listo", statuses: ["ready"] },
  { label: "Entregado", statuses: ["delivered"] },
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 px-4 py-8 sm:py-12">
      <Logo />
      {children}
      <p className="mt-auto pt-6 text-center text-xs text-muted-foreground">Portal de seguimiento de NEXUS REPAIR · Este enlace es personal: no lo compartas.</p>
    </main>
  );
}

export default async function PortalPage({ params }: PageProps<"/portal/[token]">) {
  const { token } = await params;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("portal_order", { p_token: token });
  const parsed = !error && data ? portalSchema.safeParse(data) : null;

  // Misma respuesta para token inexistente, vencido o revocado.
  if (!parsed?.success) {
    return (
      <Shell>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <Link2Off className="size-8 text-muted-foreground" />
            <p className="text-lg font-medium">Este enlace no es válido o ya venció</p>
            <p className="max-w-sm text-sm text-muted-foreground">Pedile al local un enlace nuevo para ver el estado de tu equipo.</p>
          </CardContent>
        </Card>
      </Shell>
    );
  }

  const { business, order, history, warranty, customer_first_name } = parsed.data;
  const tz = business.timezone;
  const status = order.status as RepairStatus;
  const canceled = status === "canceled";
  const stage = STAGES.findIndex((s) => s.statuses.includes(status));
  const total = order.final_price ?? order.quoted_price;
  const wa = toWhatsAppNumber(business.phone);
  const showQuote = (status === "quote_sent" || status === "awaiting_approval") && order.quoted_price !== null;

  return (
    <Shell>
      <section className="space-y-1">
        <p className="text-sm text-muted-foreground">Hola {customer_first_name},</p>
        <h1 className="text-2xl font-semibold tracking-tight">{order.device}</h1>
        <p className="text-sm text-muted-foreground">
          Orden {order.number} · {business.name} · recibido el {formatDateIn(order.received_at, tz)}
        </p>
      </section>

      <Card>
        <CardContent className="grid gap-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant={STATUS_TONES[status]} className="px-3 py-1 text-sm">
              {STATUS_LABELS[status]}
            </Badge>
            {order.estimated_delivery_at && !["ready", "delivered", "canceled"].includes(status) ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <Clock className="size-4" /> Entrega estimada: {formatDateIn(order.estimated_delivery_at, tz)}
              </span>
            ) : null}
          </div>
          {canceled ? (
            <p className="text-sm text-muted-foreground">La orden fue cancelada. Ante cualquier duda, comunicate con el local.</p>
          ) : (
            <ol className="grid grid-cols-5 gap-1" aria-label="Avance de la reparación">
              {STAGES.map((s, i) => (
                <li key={s.label} className="grid gap-1.5" aria-current={i === stage ? "step" : undefined}>
                  <span className={cn("h-1.5 rounded-full", i <= stage ? "bg-primary" : "bg-muted")} />
                  <span className={cn("text-[11px] leading-tight sm:text-xs", i === stage ? "font-medium text-foreground" : "text-muted-foreground")}>{s.label}</span>
                </li>
              ))}
            </ol>
          )}
          {showQuote ? (
            <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
              Presupuesto: <strong>{formatMoney(order.quoted_price)}</strong>. Respondé al local para aprobarlo.
            </div>
          ) : null}
        </CardContent>
      </Card>

      {total !== null ? (
        <Card>
          <CardHeader>
            <CardTitle>Importe</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <p className="text-muted-foreground">{order.final_price !== null ? "Total" : "Presupuesto"}</p>
              <p className="font-medium tabular">{formatMoney(total)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Pagado</p>
              <p className="font-medium tabular">{formatMoney(order.amount_paid)}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Saldo</p>
              <p className={cn("font-medium tabular", Number(order.balance) > 0 && "text-brand")}>{formatMoney(order.final_price !== null ? order.balance : null)}</p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {warranty ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-brand" /> Garantía
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              {warranty.status === "voided"
                ? "Anulada."
                : isPast(warranty.ends_at)
                  ? `Venció el ${formatDateIn(warranty.ends_at, tz)}.`
                  : `${warranty.status === "claimed" ? "Con un reclamo en curso. " : ""}Vigente hasta el ${formatDateIn(warranty.ends_at, tz)}.`}
            </p>
            {warranty.conditions ? <p className="whitespace-pre-wrap text-muted-foreground">{warranty.conditions}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Historial</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-3">
            {[...history].reverse().map((h, i) => (
              <li key={`${h.at}-${i}`} className="flex items-start gap-3 text-sm">
                <CircleCheck className={cn("mt-0.5 size-4 shrink-0", i === 0 ? "text-brand" : "text-muted-foreground")} />
                <span className="flex-1">{isRepairStatus(h.status) ? STATUS_LABELS[h.status] : h.status}</span>
                <span className="text-xs text-muted-foreground tabular">{formatDateTime(h.at, tz)}</span>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{business.name}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          {business.address ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <MapPin className="size-4" /> {business.address}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {business.phone ? (
              <Button asChild variant="outline" size="sm">
                <a href={`tel:${business.phone.replace(/[^\d+]/g, "")}`}>
                  <Phone /> Llamar
                </a>
              </Button>
            ) : null}
            {wa ? (
              <Button asChild size="sm">
                <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hola, consulto por la orden ${order.number}.`)}`} target="_blank" rel="noopener noreferrer">
                  <MessageCircle /> Escribir por WhatsApp
                </a>
              </Button>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </Shell>
  );
}
