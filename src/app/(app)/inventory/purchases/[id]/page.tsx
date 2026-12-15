import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { StatTile } from "@/components/shared/stat-tile";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { voidPurchaseAction } from "@/modules/finance/actions";
import { VoidButton } from "@/modules/finance/void-button";
import { getPeopleNames } from "@/modules/tenants/queries";

export const metadata: Metadata = { title: "Compra" };

export default async function PurchasePage({ params }: PageProps<"/inventory/purchases/[id]">) {
  const ctx = await requireTenant("inventory:read");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const tz = ctx.tenant.timezone;
  const { data: p } = await ctx.supabase
    .from("purchases")
    .select("*, suppliers(name), purchase_items(id, product_id, quantity, unit_cost, products(name, sku))")
    .eq("id", id)
    .eq("tenant_id", ctx.tenant.id)
    .maybeSingle();
  if (!p) notFound();
  // El egreso solo lo ve quien tiene finanzas o gastos (RLS): para el resto no se muestra.
  const { data: expense } = await ctx.supabase.from("expenses").select("id, amount, voided_at, payment_methods(name)").eq("purchase_id", id).maybeSingle();
  const names = await getPeopleNames(ctx, [p.created_by]);
  const voided = p.status === "voided";
  const canVoid = !voided && can(ctx.role, "inventory:write") && ctx.access === "full";

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/inventory/purchases">
          <ArrowLeft /> Compras
        </Link>
      </Button>
      <PageHeader
        eyebrow="Compra a proveedor"
        title={p.number}
        description={`${formatDate(p.purchased_at, "long")} · cargada por ${names.get(p.created_by ?? "") ?? "—"}`}
        actions={
          canVoid ? (
            <VoidButton
              action={voidPurchaseAction.bind(null, p.id)}
              title="Anular compra"
              label="Anular compra"
              description="Se retira del stock lo que ingresó con esta compra, se corrige el costo promedio y se anula el gasto asociado. No se puede si esas unidades ya se usaron o vendieron."
            />
          ) : null
        }
      />
      {voided ? (
        <p role="status" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm">
          Compra anulada el {formatDateTime(p.voided_at, tz)}: {p.void_reason}
        </p>
      ) : null}
      <dl className="mb-6 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <StatTile label="Total" value={formatMoney(p.total)} highlight />
        <StatTile label="Proveedor" value={p.suppliers?.name ?? "—"} />
        <StatTile label="Factura / remito" value={p.invoice_ref ?? "—"} />
        <StatTile
          label="Pago"
          value={expense ? `${expense.payment_methods?.name ?? "Pagada"}${expense.voided_at ? " (anulado)" : ""}` : can(ctx.role, "finance:read") || can(ctx.role, "expenses:write") ? "Sin registrar" : "—"}
        />
      </dl>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Producto</TableHead>
                <TableHead className="text-right">Cant.</TableHead>
                <TableHead className="text-right">Costo unit.</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.purchase_items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Link href={`/inventory/${i.product_id}`} className="font-medium hover:text-brand">
                      {i.products?.name ?? "Producto"}
                    </Link>
                    {i.products?.sku ? <div className="text-xs text-muted-foreground">{i.products.sku}</div> : null}
                  </TableCell>
                  <TableCell className="text-right tabular">{formatNumber(i.quantity)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(i.unit_cost)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(i.quantity * i.unit_cost)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
        {p.notes ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Notas</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">{p.notes}</CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
