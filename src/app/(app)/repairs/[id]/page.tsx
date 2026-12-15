import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, FileText, MessageCircle, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { isoToZonedDate, isPast } from "@/lib/dates";
import { formatDateIn, formatDateTime } from "@/lib/format";
import { toWhatsAppNumber } from "@/lib/phone";
import { uuid } from "@/lib/validation/schemas";
import { maskImei } from "@/modules/customers/schema";
import { CancelOrderButton, DeleteOrderButton } from "@/modules/repairs/order-danger";
import { OrderEditForm } from "@/modules/repairs/order-edit-form";
import { PartsPanel } from "@/modules/repairs/parts-panel";
import { getActiveMethods, isCashOpen } from "@/modules/finance/queries";
import { PaymentsPanel } from "@/modules/repairs/payments-panel";
import { PhotosPanel } from "@/modules/repairs/photos-panel";
import { SignaturePad } from "@/modules/repairs/signature-pad";
import { StatusControl } from "@/modules/repairs/status-control";
import { CLOSED_STATUSES, STATUS_LABELS, STATUS_TONES } from "@/modules/repairs/status";
import { getTeam } from "@/modules/tenants/queries";
import { SendMessageForm } from "@/modules/automations/send-message";
import { DELIVERY_LABELS, JOB_STATUS_LABELS, type JobStatus } from "@/modules/automations/schema";
import { PortalPanel } from "@/modules/portal/portal-panel";
import { warrantyState } from "@/modules/warranties/state";

export const metadata: Metadata = { title: "Orden de reparación" };

export default async function RepairPage({ params }: PageProps<"/repairs/[id]">) {
  const ctx = await requireTenant("repairs:read");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const { supabase, tenant, role } = ctx;
  const seePayments = can(role, "payments:register") || can(role, "finance:read");

  const { data: order } = await supabase
    .from("repair_orders")
    .select("*, customers(id, full_name, phone, email), devices(brand, model, color, imei, serial_number)")
    .eq("id", id)
    .eq("tenant_id", tenant.id)
    .maybeSingle();
  if (!order) notFound();

  const [team, history, parts, photos, policies, payments, methods, warranty, tenantRow] = await Promise.all([
    getTeam(ctx),
    supabase.from("repair_status_history").select("id, from_status, to_status, note, changed_by, created_at").eq("repair_order_id", id).order("created_at", { ascending: false }),
    supabase
      .from("repair_parts")
      .select("id, product_id, description, quantity, unit_cost, unit_price, reverted_at")
      .eq("repair_order_id", id)
      .order("created_at"),
    supabase.from("repair_photos").select("id, storage_path, kind, caption").eq("repair_order_id", id).order("created_at"),
    supabase.from("warranty_policies").select("id, name, days, is_active").eq("tenant_id", tenant.id).order("days"),
    seePayments
      ? supabase
          .from("payments")
          .select("id, amount, paid_at, reference, voided_at, void_reason, payment_methods(name)")
          .eq("repair_order_id", id)
          .order("paid_at", { ascending: false })
      : Promise.resolve({ data: [] }),
    getActiveMethods(ctx).then((data) => ({ data })),
    can(role, "warranties:read") ? supabase.from("warranties").select("id, ends_at, status").eq("repair_order_id", id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("tenants").select("receipt_terms").eq("id", tenant.id).single(),
  ]);
  const canMessage = can(role, "messages:send");
  const [portalLinks, waAccount, templates, jobs] = await Promise.all([
    supabase
      .from("portal_tokens")
      .select("id, created_at, expires_at, view_count, last_viewed_at, created_by")
      .eq("repair_order_id", id)
      .is("revoked_at", null)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(5),
    supabase.from("whatsapp_accounts").select("status").eq("tenant_id", tenant.id).maybeSingle(),
    canMessage ? supabase.from("message_templates").select("id, name").eq("tenant_id", tenant.id).eq("active", true).order("name") : Promise.resolve({ data: [] }),
    canMessage
      ? supabase
          .from("automation_jobs")
          .select("id, status, created_at, message_templates(name), message_logs(status)")
          .eq("repair_order_id", id)
          .order("created_at", { ascending: false })
          .limit(5)
      : Promise.resolve({ data: [] }),
  ]);
  const waConnected = waAccount.data?.status === "connected";
  const cashOpen = seePayments && can(role, "payments:register") ? await isCashOpen(ctx) : false;

  // URLs firmadas de corta duración: el bucket es privado.
  const paths = [...(photos.data ?? []).map((p) => p.storage_path), ...(order.intake_signature_path ? [order.intake_signature_path] : [])];
  const signed = paths.length ? (await supabase.storage.from("nexus").createSignedUrls(paths, 60 * 30)).data ?? [] : [];
  const urlFor = new Map(signed.map((s) => [s.path, s.signedUrl]));

  const names = new Map(team.map((m) => [m.id, m.name]));
  const writable = ctx.access === "full";
  const canWrite = can(role, "repairs:write") && writable;
  const closed = CLOSED_STATUSES.includes(order.status);
  const total = order.final_price ?? order.quoted_price;
  const balance = Math.max(0, (order.final_price ?? order.quoted_price ?? 0) - order.amount_paid);
  const activeParts = (parts.data ?? []).filter((p) => !p.reverted_at);
  const showCosts = can(role, "finance:read") || can(role, "inventory:write");
  const technicians = team.filter((m) => ["owner", "admin", "technician"].includes(m.role)).map((m) => ({ id: m.id, name: m.name }));
  const wa = toWhatsAppNumber(order.contact_phone ?? order.customers?.phone);
  const overdue = !["ready", "delivered", "canceled"].includes(order.status) && isPast(order.estimated_delivery_at);

  return (
    <>
      <PageHeader
        eyebrow={`Orden ${order.order_number}`}
        title={`${order.devices?.brand ?? ""} ${order.devices?.model ?? ""}`.trim() || order.order_number}
        description={`Recibido el ${formatDateTime(order.received_at, tenant.timezone)}`}
        actions={
          <>
            <Badge variant={STATUS_TONES[order.status]} className="px-3 py-1 text-sm">
              {STATUS_LABELS[order.status]}
            </Badge>
            <Button asChild variant="outline">
              <a href={`/repairs/${order.id}/receipt`} target="_blank" rel="noopener">
                <FileText /> Comprobante PDF
              </a>
            </Button>
            {wa ? (
              <Button asChild variant="outline">
                <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">
                  <MessageCircle /> WhatsApp
                </a>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="grid gap-4 lg:col-span-2">
          {canWrite && !closed ? (
            <Card>
              <CardHeader>
                <CardTitle>Estado</CardTitle>
                <CardDescription>
                  {overdue ? <span className="text-destructive">Demorada: la entrega estimada era el {formatDateIn(order.estimated_delivery_at, tenant.timezone)}.</span> : "Cada cambio queda en el historial."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <StatusControl
                  orderId={order.id}
                  status={order.status}
                  balance={balance}
                  hasFinalPrice={order.final_price !== null}
                  hasQuote={order.quoted_price !== null}
                  canDeliverWithDebt={can(role, "repairs:deliver_with_debt")}
                />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Datos de la orden</CardTitle>
            </CardHeader>
            <CardContent>
              <OrderEditForm
                order={{
                  id: order.id,
                  contact_phone: order.contact_phone,
                  reported_issue: order.reported_issue,
                  intake_condition: order.intake_condition,
                  accessories: order.accessories,
                  diagnosis: order.diagnosis,
                  work_performed: order.work_performed,
                  service_type: order.service_type,
                  labor_cost: order.labor_cost,
                  quoted_price: order.quoted_price,
                  final_price: order.final_price,
                  technician_id: order.technician_id,
                  estimated_delivery_date: isoToZonedDate(order.estimated_delivery_at, tenant.timezone),
                  warranty_policy_id: order.warranty_policy_id,
                  notes: order.notes,
                }}
                technicians={technicians}
                policies={(policies.data ?? []).filter((p) => p.is_active || p.id === order.warranty_policy_id)}
                locked={closed}
                readOnly={!canWrite}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Repuestos</CardTitle>
              <CardDescription>Los de inventario descuentan stock; al quitarlos o cancelar la orden se pueden devolver.</CardDescription>
            </CardHeader>
            <CardContent>
              <PartsPanel orderId={order.id} parts={parts.data ?? []} editable={canWrite && !closed} showCosts={showCosts} canUseInventory={can(role, "inventory:read")} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Fotos</CardTitle>
            </CardHeader>
            <CardContent>
              <PhotosPanel
                orderId={order.id}
                photos={(photos.data ?? []).map((p) => ({ id: p.id, kind: p.kind, caption: p.caption, url: urlFor.get(p.storage_path) ?? null }))}
                editable={canWrite}
              />
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Cliente</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              {order.customers ? (
                <Link href={`/customers/${order.customers.id}`} className="font-medium hover:text-brand">
                  {order.customers.full_name}
                </Link>
              ) : null}
              <p className="text-muted-foreground">{order.contact_phone ?? order.customers?.phone ?? "Sin teléfono"}</p>
              <div className="pt-2 text-muted-foreground">
                <p>
                  Equipo:{" "}
                  <span className="text-foreground">
                    {order.devices?.brand} {order.devices?.model}
                    {order.devices?.color ? ` · ${order.devices.color}` : ""}
                  </span>
                </p>
                <p>IMEI: {maskImei(order.devices?.imei)}</p>
                <p>Técnico: {order.technician_id ? (names.get(order.technician_id) ?? "—") : "sin asignar"}</p>
                {order.estimated_delivery_at ? <p>Entrega estimada: {formatDateIn(order.estimated_delivery_at, tenant.timezone)}</p> : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Seguimiento del cliente</CardTitle>
              <CardDescription>Enlace privado para que el cliente vea el estado sin llamar.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <PortalPanel
                orderId={order.id}
                orderNumber={order.order_number}
                businessName={tenant.name}
                whatsapp={wa}
                links={(portalLinks.data ?? []).map((l) => ({ ...l, automatic: l.created_by === null }))}
                canWrite={canWrite && order.status !== "canceled"}
                timeZone={tenant.timezone}
              />
              {canMessage ? (
                <div className="grid gap-2 border-t border-border pt-4">
                  <p className="text-sm font-medium">Mensaje por WhatsApp</p>
                  {waConnected ? (
                    writable ? (
                      <SendMessageForm orderId={order.id} templates={templates.data ?? []} />
                    ) : null
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      WhatsApp Business no está conectado: los mensajes automáticos y desde plantilla están desactivados.
                      {can(role, "settings:manage") ? (
                        <>
                          {" "}
                          <Link href="/settings/whatsapp" className="text-brand underline-offset-4 hover:underline">
                            Conectar
                          </Link>
                        </>
                      ) : null}
                    </p>
                  )}
                  {(jobs.data ?? []).length ? (
                    <ul className="grid gap-1 text-xs text-muted-foreground">
                      {(jobs.data ?? []).map((j) => (
                        <li key={j.id} className="flex justify-between gap-2">
                          <span className="truncate">
                            {formatDateTime(j.created_at, tenant.timezone)} · {j.message_templates?.name ?? "—"}
                          </span>
                          <span className="shrink-0 text-foreground">
                            {j.message_logs[0] ? (DELIVERY_LABELS[j.message_logs[0].status] ?? j.message_logs[0].status) : JOB_STATUS_LABELS[j.status as JobStatus]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </CardContent>
          </Card>

          {seePayments ? (
            <Card>
              <CardHeader>
                <CardTitle>Pagos</CardTitle>
              </CardHeader>
              <CardContent>
                <PaymentsPanel
                  orderId={order.id}
                  payments={(payments.data ?? []).map((p) => ({
                    id: p.id,
                    amount: p.amount,
                    paid_at: p.paid_at,
                    reference: p.reference,
                    voided_at: p.voided_at,
                    void_reason: p.void_reason,
                    method: p.payment_methods?.name ?? "—",
                  }))}
                  total={total}
                  paid={order.amount_paid}
                  methods={methods.data ?? []}
                  cashOpen={cashOpen}
                  canRegister={can(role, "payments:register") && writable && order.status !== "canceled"}
                  canVoid={can(role, "payments:void") && writable}
                  timeZone={tenant.timezone}
                />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Conformidad</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              {order.customer_accepted_at ? (
                <p className="flex items-center gap-2 text-success">
                  <CheckCircle2 className="size-4" /> Condiciones aceptadas el {formatDateTime(order.customer_accepted_at, tenant.timezone)}
                </p>
              ) : (
                <p className="text-muted-foreground">El cliente todavía no aceptó las condiciones de recepción.</p>
              )}
              {order.intake_signature_path && urlFor.get(order.intake_signature_path) ? (
                // eslint-disable-next-line @next/next/no-img-element -- URL firmada y temporal de Storage
                <img src={urlFor.get(order.intake_signature_path)!} alt="Firma del cliente" className="h-24 w-auto rounded border border-border bg-white object-contain" />
              ) : null}
              {canWrite && !closed ? <SignaturePad orderId={order.id} terms={tenantRow.data?.receipt_terms ?? null} signed={Boolean(order.intake_signature_path)} /> : null}
            </CardContent>
          </Card>

          {warranty.data ? (
            <Card>
              <CardHeader>
                <CardTitle>Garantía</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <Link href={`/warranties/${warranty.data.id}`} className="flex items-center gap-2 hover:text-brand">
                  <ShieldCheck className="size-4" />
                  {warrantyState(warranty.data).label} · hasta el{" "}
                  {formatDateIn(warranty.data.ends_at, tenant.timezone)}
                </Link>
              </CardContent>
            </Card>
          ) : order.status === "delivered" && order.warranty_days === 0 ? (
            <Card>
              <CardContent className="text-sm text-muted-foreground">Entregada sin garantía.</CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle>Historial</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="relative space-y-3 border-l border-border pl-4 text-sm">
                {(history.data ?? []).map((h) => (
                  <li key={h.id}>
                    <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-primary" aria-hidden />
                    <p className="font-medium">{STATUS_LABELS[h.to_status as keyof typeof STATUS_LABELS] ?? h.to_status}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(h.created_at, tenant.timezone)}
                      {h.changed_by ? ` · ${names.get(h.changed_by) ?? "ex empleado"}` : ""}
                    </p>
                    {h.note ? <p className="text-xs text-muted-foreground">{h.note}</p> : null}
                  </li>
                ))}
              </ol>
              {order.status === "canceled" && order.canceled_reason ? <p className="mt-3 text-sm text-muted-foreground">Motivo de cancelación: {order.canceled_reason}</p> : null}
            </CardContent>
          </Card>

          {canWrite && !closed ? (
            <div className="flex flex-wrap gap-2">
              <CancelOrderButton orderId={order.id} hasStockParts={activeParts.some((p) => p.product_id)} />
              {can(role, "repairs:delete") && order.amount_paid === 0 && !activeParts.some((p) => p.product_id) ? <DeleteOrderButton orderId={order.id} /> : null}
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
