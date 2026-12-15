import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { StatTile } from "@/components/shared/stat-tile";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { voidSaleAction } from "@/modules/finance/actions";
import { VoidButton } from "@/modules/finance/void-button";
import { getPeopleNames } from "@/modules/tenants/queries";

export const metadata: Metadata = { title: "Venta" };

export default async function SalePage({ params }: PageProps<"/finance/sales/[id]">) {
  const ctx = await requireTenant(["payments:register", "finance:read"]);
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const tz = ctx.tenant.timezone;
  const { data: s } = await ctx.supabase
    .from("sales")
    .select("*, customers(id, full_name), sale_items(id, product_id, description, quantity, unit_price), payments(id, amount, paid_at, voided_at, payment_methods(name))")
    .eq("id", id)
    .eq("tenant_id", ctx.tenant.id)
    .maybeSingle();
  if (!s) notFound();
  const names = await getPeopleNames(ctx, [s.created_by]);
  const showCosts = can(ctx.role, "finance:read");
  const voided = s.status === "voided";
  const canVoid = !voided && can(ctx.role, "payments:void") && ctx.access === "full";

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/finance/sales">
          <ArrowLeft /> Ventas
        </Link>
      </Button>
      <PageHeader
        eyebrow="Venta de mostrador"
        title={s.number}
        description={`${formatDateTime(s.sold_at, tz)} · ${names.get(s.created_by ?? "") ?? "—"}`}
        actions={
          canVoid ? (
            <VoidButton
              action={voidSaleAction.bind(null, s.id)}
              title="Anular venta"
              label="Anular venta"
              description="Los productos vuelven al stock y el cobro queda anulado. No se puede anular si se cobró en efectivo en una caja ya cerrada."
            />
          ) : null
        }
      />
      {voided ? (
        <p role="status" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm">
          Venta anulada el {formatDateTime(s.voided_at, tz)}: {s.void_reason}
        </p>
      ) : null}

      <dl className="mb-6 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <StatTile label="Total" value={formatMoney(s.total)} highlight />
        {showCosts ? <StatTile label="Costo de lo vendido" value={formatMoney(s.cost_total)} /> : null}
        {showCosts ? <StatTile label="Margen" value={formatMoney(s.total - s.cost_total)} /> : null}
        <StatTile label="Cliente" value={s.customers?.full_name ?? "Sin cliente"} />
      </dl>

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ítem</TableHead>
                <TableHead className="text-right">Cant.</TableHead>
                <TableHead className="text-right">Precio</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.sale_items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    {i.product_id ? (
                      <Link href={`/inventory/${i.product_id}`} className="font-medium hover:text-brand">
                        {i.description}
                      </Link>
                    ) : (
                      i.description
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular">{formatNumber(i.quantity)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(i.unit_price)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(i.quantity * i.unit_price)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Cobro</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            {s.payments.length === 0 ? <p className="text-muted-foreground">Sin cobro (total en cero).</p> : null}
            {s.payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-2">
                <span className={p.voided_at ? "text-muted-foreground line-through" : ""}>
                  {p.payment_methods?.name} · {formatDateTime(p.paid_at, tz)}
                </span>
                <span className="font-medium tabular">{formatMoney(p.amount)}</span>
                {p.voided_at ? <Badge variant="outline">Anulado</Badge> : null}
              </div>
            ))}
            {s.customers ? (
              <Link href={`/customers/${s.customers.id}`} className="text-brand hover:underline">
                Ver ficha del cliente
              </Link>
            ) : null}
            {s.notes ? <p className="mt-2 rounded-lg bg-muted/40 p-3">{s.notes}</p> : null}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
