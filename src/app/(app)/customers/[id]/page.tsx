import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Mail, MessageCircle, Pencil, Phone, Plus, Smartphone, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatDateIn, formatMoney } from "@/lib/format";
import { toWhatsAppNumber } from "@/lib/phone";
import { uuid } from "@/lib/validation/schemas";
import { CustomerArchiveButton, CustomerDeleteButton } from "@/modules/customers/customer-actions";
import { DeviceDialog } from "@/modules/customers/device-dialog";
import { CONTACT_LABELS, maskImei, SEGMENT_LABELS, type ContactPreference, type Segment } from "@/modules/customers/schema";
import { STATUS_LABELS, STATUS_TONES } from "@/modules/repairs/status";

export const metadata: Metadata = { title: "Cliente" };

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const ctx = await requireTenant("customers:read");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  const [{ data: customer }, { data: devices }, { data: orders }, { count: referrals }] = await Promise.all([
    ctx.supabase
      .from("customers")
      .select("*")
      .eq("id", id)
      .eq("tenant_id", ctx.tenant.id)
      .maybeSingle(),
    ctx.supabase.from("devices").select("id, brand, model, color, imei, serial_number, notes").eq("customer_id", id).eq("tenant_id", ctx.tenant.id).order("created_at"),
    can(ctx.role, "repairs:read")
      ? ctx.supabase
          .from("repair_orders")
          .select("id, order_number, status, received_at, delivered_at, quoted_price, final_price, amount_paid, reported_issue, devices(brand, model)")
          .eq("customer_id", id)
          .eq("tenant_id", ctx.tenant.id)
          .order("received_at", { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [] as never[] }),
    ctx.supabase.from("customers").select("id", { count: "exact", head: true }).eq("referred_by", id).eq("tenant_id", ctx.tenant.id),
  ]);
  if (!customer) notFound();
  const referrer = customer.referred_by
    ? (await ctx.supabase.from("customers").select("id, full_name").eq("id", customer.referred_by).eq("tenant_id", ctx.tenant.id).maybeSingle()).data
    : null;

  const canWrite = can(ctx.role, "customers:write") && ctx.access === "full";
  const canRepair = can(ctx.role, "repairs:write") && ctx.access === "full";
  const owed = (orders ?? [])
    .filter((o) => o.status === "delivered")
    .reduce((sum, o) => sum + Math.max(0, (o.final_price ?? o.quoted_price ?? 0) - o.amount_paid), 0);
  const delivered = (orders ?? []).filter((o) => o.status === "delivered");
  const billed = delivered.reduce((s, o) => s + (o.final_price ?? 0), 0);
  const wa = toWhatsAppNumber(customer.phone);

  return (
    <>
      <PageHeader
        eyebrow="Cliente"
        title={customer.full_name}
        description={customer.archived_at ? `Archivado el ${formatDate(customer.archived_at)}` : `Cliente desde ${formatDate(customer.created_at)}`}
        actions={
          <>
            {canRepair && !customer.archived_at ? (
              <Button asChild>
                <Link href={`/repairs/new?customer=${customer.id}`}>
                  <Wrench /> Nueva orden
                </Link>
              </Button>
            ) : null}
            {canWrite ? (
              <>
                <Button asChild variant="outline">
                  <Link href={`/customers/${customer.id}/edit`}>
                    <Pencil /> Editar
                  </Link>
                </Button>
                <CustomerArchiveButton id={customer.id} archived={Boolean(customer.archived_at)} />
              </>
            ) : null}
            {can(ctx.role, "customers:delete") && ctx.access === "full" && (orders ?? []).length === 0 ? <CustomerDeleteButton id={customer.id} /> : null}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Contacto</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge variant={customer.segment === "problematic" ? "destructive" : customer.segment === "vip" ? "default" : "secondary"}>
                {SEGMENT_LABELS[customer.segment as Segment]}
              </Badge>
              <Badge variant="outline">Prefiere: {CONTACT_LABELS[customer.contact_preference as ContactPreference]}</Badge>
              {customer.tags.map((t) => (
                <Badge key={t} variant="outline">
                  #{t}
                </Badge>
              ))}
            </div>
            <dl className="grid gap-2">
              <div className="flex items-center gap-2">
                <Phone className="size-4 text-muted-foreground" />
                <dd>{customer.phone ?? "Sin teléfono"}</dd>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="size-4 text-muted-foreground" />
                <dd>{customer.email ?? "Sin correo"}</dd>
              </div>
              {customer.document_id ? (
                <div className="text-muted-foreground">
                  DNI/CUIT: <span className="text-foreground">{customer.document_id}</span>
                </div>
              ) : null}
              {referrer ? (
                <div className="text-muted-foreground">
                  Referido por{" "}
                  <Link className="text-foreground underline-offset-4 hover:underline" href={`/customers/${referrer.id}`}>
                    {referrer.full_name}
                  </Link>
                </div>
              ) : null}
              {referrals ? <div className="text-muted-foreground">Recomendó a {referrals} cliente{referrals === 1 ? "" : "s"}.</div> : null}
              <div className="text-muted-foreground">
                Promociones:{" "}
                <span className="text-foreground">{customer.marketing_consent ? `acepta (desde ${formatDate(customer.marketing_consent_at)})` : "no autorizadas"}</span>
              </div>
            </dl>
            {wa ? (
              <Button asChild variant="outline" size="sm">
                <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">
                  <MessageCircle /> Abrir chat de WhatsApp
                </a>
              </Button>
            ) : null}
            {customer.notes ? <p className="whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-muted-foreground">{customer.notes}</p> : null}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="gap-1 px-5 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Órdenes</p>
              <p className="text-2xl font-semibold tabular">{(orders ?? []).length}</p>
            </Card>
            <Card className="gap-1 px-5 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Facturado</p>
              <p className="text-2xl font-semibold tabular">{formatMoney(billed)}</p>
            </Card>
            <Card className="gap-1 px-5 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Saldo adeudado</p>
              <p className={`text-2xl font-semibold tabular ${owed > 0 ? "text-destructive" : ""}`}>{formatMoney(owed)}</p>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle>Equipos</CardTitle>
                <CardDescription>IMEI enmascarado. Nunca se registran contraseñas de desbloqueo.</CardDescription>
              </div>
              {canWrite ? (
                <DeviceDialog
                  customerId={customer.id}
                  trigger={
                    <Button variant="outline" size="sm">
                      <Plus /> Agregar
                    </Button>
                  }
                />
              ) : null}
            </CardHeader>
            <CardContent>
              {(devices ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin equipos registrados.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {devices!.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <div className="flex items-center gap-3">
                        <Smartphone className="size-4 text-muted-foreground" />
                        <div>
                          <p className="font-medium">
                            {d.brand} {d.model}
                            {d.color ? <span className="font-normal text-muted-foreground"> · {d.color}</span> : null}
                          </p>
                          <p className="text-xs text-muted-foreground">IMEI {maskImei(d.imei)}</p>
                        </div>
                      </div>
                      {canWrite ? (
                        <DeviceDialog
                          customerId={customer.id}
                          device={{ id: d.id, brand: d.brand, model: d.model, color: d.color, serial_number: d.serial_number, notes: d.notes, imei_last4: d.imei ? d.imei.slice(-4) : null }}
                          trigger={
                            <Button variant="ghost" size="icon-sm" aria-label={`Editar ${d.brand} ${d.model}`}>
                              <Pencil />
                            </Button>
                          }
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {can(ctx.role, "repairs:read") ? (
            <Card>
              <CardHeader>
                <CardTitle>Historial de reparaciones</CardTitle>
              </CardHeader>
              <CardContent>
                {(orders ?? []).length === 0 ? (
                  <EmptyState icon={Wrench} title="Sin reparaciones" description="Las órdenes de este cliente aparecerán acá." className="py-8" />
                ) : (
                  <ul className="divide-y divide-border">
                    {orders!.map((o) => {
                      const total = o.final_price ?? o.quoted_price;
                      const balance = (total ?? 0) - o.amount_paid;
                      return (
                        <li key={o.id} className="relative flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                          <div className="min-w-0">
                            <Link href={`/repairs/${o.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                              {o.order_number}
                            </Link>{" "}
                            <span className="text-muted-foreground">
                              · {o.devices?.brand} {o.devices?.model} · {formatDateIn(o.received_at, ctx.tenant.timezone)}
                            </span>
                            <p className="truncate text-xs text-muted-foreground">{o.reported_issue}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            {total !== null ? <span className="tabular">{formatMoney(total)}</span> : null}
                            {o.status === "delivered" && balance > 0 ? <Badge variant="destructive">Debe {formatMoney(balance)}</Badge> : null}
                            <Badge variant={STATUS_TONES[o.status]}>{STATUS_LABELS[o.status]}</Badge>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
