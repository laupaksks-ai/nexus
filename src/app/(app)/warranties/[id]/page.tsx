import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDateIn, formatDateTime } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { CLAIM_STATUS_LABELS } from "@/modules/warranties/schema";
import { warrantyState } from "@/modules/warranties/state";
import { OpenClaimDialog, ResolveClaimDialog, VoidWarrantyButton } from "@/modules/warranties/warranty-forms";

export const metadata: Metadata = { title: "Garantía" };

export default async function WarrantyPage({ params }: PageProps<"/warranties/[id]">) {
  const ctx = await requireTenant("warranties:read");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const { data: w } = await ctx.supabase
    .from("warranties")
    .select("*, warranty_policies(name), repair_orders!inner(id, order_number, customer_id, delivered_at, work_performed, customers(full_name, phone), devices(brand, model))")
    .eq("id", id)
    .eq("tenant_id", ctx.tenant.id)
    .maybeSingle();
  if (!w) notFound();

  const [{ data: claims }, { data: laterOrders }] = await Promise.all([
    ctx.supabase.from("warranty_claims").select("*, repair_orders:new_repair_order_id(id, order_number)").eq("warranty_id", id).order("reported_at", { ascending: false }),
    ctx.supabase
      .from("repair_orders")
      .select("id, order_number, received_at")
      .eq("tenant_id", ctx.tenant.id)
      .eq("customer_id", w.repair_orders.customer_id)
      .neq("id", w.repair_orders.id)
      .gte("received_at", w.starts_at)
      .order("received_at", { ascending: false })
      .limit(20),
  ]);
  const st = warrantyState(w);
  const canWrite = can(ctx.role, "warranties:write") && ctx.access === "full";
  const tz = ctx.tenant.timezone;
  const orderOptions = (laterOrders ?? []).map((o) => ({ id: o.id, label: `${o.order_number} · ${formatDateIn(o.received_at, tz)}` }));

  return (
    <>
      <PageHeader
        eyebrow="Garantía"
        title={`${w.repair_orders.devices?.brand ?? ""} ${w.repair_orders.devices?.model ?? ""}`.trim()}
        description={`Orden ${w.repair_orders.order_number} · ${w.repair_orders.customers?.full_name ?? ""}`}
        actions={
          <>
            <Badge variant={st.tone} className="px-3 py-1 text-sm">
              {st.label}
            </Badge>
            {canWrite && st.active ? <OpenClaimDialog warrantyId={w.id} /> : null}
            {canWrite && can(ctx.role, "repairs:write") && st.active ? (
              <Button asChild variant="outline">
                <Link href={`/repairs/new?customer=${w.repair_orders.customer_id}`}>
                  <Wrench /> Nueva orden por garantía
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Cobertura</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              Desde <strong>{formatDateIn(w.starts_at, tz)}</strong> hasta <strong>{formatDateIn(w.ends_at, tz)}</strong>
            </p>
            {w.warranty_policies?.name ? <p className="text-muted-foreground">Política: {w.warranty_policies.name}</p> : null}
            {w.service_type ? <p className="text-muted-foreground">Servicio: {w.service_type}</p> : null}
            {w.repair_orders.work_performed ? <p className="text-muted-foreground">Trabajo: {w.repair_orders.work_performed}</p> : null}
            {w.conditions ? <p className="whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">{w.conditions}</p> : null}
            {w.status === "voided" && w.voided_reason ? <p className="text-destructive">Anulada: {w.voided_reason}</p> : null}
            <Link href={`/repairs/${w.repair_orders.id}`} className="block text-brand hover:underline">
              Ver orden {w.repair_orders.order_number}
            </Link>
            {canWrite && w.status !== "voided" ? <VoidWarrantyButton warrantyId={w.id} /> : null}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Reclamos</CardTitle>
          </CardHeader>
          <CardContent>
            {(claims ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin reclamos.</p>
            ) : (
              <ul className="divide-y divide-border">
                {claims!.map((c) => (
                  <li key={c.id} className="grid gap-1 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-muted-foreground">{formatDateTime(c.reported_at, tz)}</span>
                      <Badge variant={c.status === "open" ? "warning" : c.status === "resolved" ? "success" : "outline"}>{CLAIM_STATUS_LABELS[c.status]}</Badge>
                    </div>
                    <p className="whitespace-pre-wrap">{c.description}</p>
                    {c.resolution ? (
                      <p className="text-muted-foreground">
                        Resolución ({formatDateIn(c.resolved_at, tz)}): {c.resolution}
                      </p>
                    ) : null}
                    {c.repair_orders ? (
                      <Link href={`/repairs/${c.repair_orders.id}`} className="text-brand hover:underline">
                        Orden {c.repair_orders.order_number}
                      </Link>
                    ) : null}
                    {canWrite && c.status === "open" ? (
                      <div>
                        <ResolveClaimDialog warrantyId={w.id} claimId={c.id} orders={orderOptions} />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
