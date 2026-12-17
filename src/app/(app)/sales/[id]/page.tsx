import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { PrintButton } from "@/components/shared/print-button";
import { can } from "@/lib/auth/permissions";
import { homePath, requireOrg } from "@/lib/auth/session";
import { formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { CancelSaleButton } from "@/modules/sales/cancel-sale";
import { getPeopleNames } from "@/server/people";
import type { Sale, SaleItem } from "@/types/domain";

export const metadata: Metadata = { title: "Comprobante de venta" };

export default async function SalePage({ params }: PageProps<"/sales/[id]">) {
  const ctx = await requireOrg();
  if (!can(ctx, "pos:sell") && !can(ctx, "sales:view_all")) redirect(`${homePath(ctx)}?denied=1`);
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  // RLS: un empleado sin sales:view_all solo ve sus propias ventas.
  const { data } = await ctx.supabase
    .from("sales")
    .select("*, customers(id, name), sale_items(*), sale_payments(amount, tendered, payment_methods(name, kind))")
    .eq("org_id", ctx.org.id)
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const sale = data as Sale & {
    customers: { id: string; name: string } | null;
    sale_items: SaleItem[];
    sale_payments: { amount: number; tendered: number; payment_methods: { name: string; kind: string } | null }[];
  };
  const people = await getPeopleNames(ctx, [sale.created_by, sale.cancelled_by]);
  const items = [...sale.sale_items].sort((a, b) => a.position - b.position);
  const org = ctx.org;
  const cancelled = sale.status === "cancelled";

  return (
    <div className="mx-auto grid w-full max-w-xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/sales" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Ventas
        </Link>
        <div className="flex gap-2">
          {!cancelled && can(ctx, "sales:cancel") ? <CancelSaleButton saleId={sale.id} number={sale.number} /> : null}
          <PrintButton label="Imprimir comprobante" />
        </div>
      </div>

      <Card className="receipt print:border-0 print:shadow-none">
        <CardContent className="grid gap-4 font-mono text-sm">
          <header className="grid gap-0.5 text-center">
            <p className="text-base font-bold">{org.legal_name || org.name}</p>
            {org.tax_id ? <p>CUIT {org.tax_id}</p> : null}
            {org.address ? <p>{org.address}</p> : null}
            {org.phone ? <p>Tel. {org.phone}</p> : null}
          </header>
          <div className="border-y border-dashed border-border py-2 text-center">
            <p className="font-bold uppercase">Comprobante interno</p>
            <p className="text-xs">No válido como factura</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-2 text-xs">
            <dt>Venta</dt>
            <dd className="text-right font-bold">#{sale.number}</dd>
            <dt>Fecha</dt>
            <dd className="text-right">{formatDateTime(sale.created_at)}</dd>
            <dt>Atendió</dt>
            <dd className="text-right">{sale.created_by ? people.get(sale.created_by) ?? "—" : "—"}</dd>
            {sale.customers ? (
              <>
                <dt>Cliente</dt>
                <dd className="text-right">{sale.customers.name}</dd>
              </>
            ) : null}
          </dl>

          {cancelled ? (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-center font-sans">
              <Badge variant="destructive">ANULADA</Badge>
              <p className="mt-1 text-xs">
                {formatDateTime(sale.cancelled_at)} por {sale.cancelled_by ? people.get(sale.cancelled_by) ?? "—" : "—"}
              </p>
              {sale.cancel_reason ? <p className="text-xs">Motivo: {sale.cancel_reason}</p> : null}
            </div>
          ) : null}

          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-dashed border-border text-left">
                <th className="py-1 font-normal">Cant. × Descripción</th>
                <th className="py-1 text-right font-normal">Importe</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="align-top">
                  <td className="py-1 pr-2">
                    {formatNumber(Number(i.quantity), 3)} × {i.description}
                    <span className="block text-muted-foreground">
                      {formatMoney(i.unit_price)} c/u{Number(i.discount) > 0 ? ` · desc. ${formatMoney(i.discount)}` : ""}
                    </span>
                  </td>
                  <td className="py-1 text-right tabular">{formatMoney(i.line_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="grid grid-cols-2 gap-x-2 border-t border-dashed border-border pt-2">
            {Number(sale.discount_total) > 0 ? (
              <>
                <dt>Subtotal</dt>
                <dd className="text-right tabular">{formatMoney(sale.subtotal)}</dd>
                <dt>Descuento</dt>
                <dd className="text-right tabular">−{formatMoney(Number(sale.subtotal) - Number(sale.total))}</dd>
              </>
            ) : null}
            <dt className="text-base font-bold">TOTAL</dt>
            <dd className="text-right text-base font-bold tabular">{formatMoney(sale.total)}</dd>
            {sale.sale_payments.map((p, idx) => (
              <div key={idx} className="col-span-2 grid grid-cols-2">
                <dt>{p.payment_methods?.name ?? "Pago"}</dt>
                <dd className="text-right tabular">{formatMoney(p.tendered)}</dd>
              </div>
            ))}
            {Number(sale.change_amount) > 0 ? (
              <>
                <dt>Vuelto</dt>
                <dd className="text-right tabular">{formatMoney(sale.change_amount)}</dd>
              </>
            ) : null}
          </dl>
          {sale.notes ? <p className="text-xs">Nota: {sale.notes}</p> : null}
          {org.receipt_footer ? <p className="whitespace-pre-line text-center text-xs">{org.receipt_footer}</p> : null}
          <p className="text-center text-[10px] text-muted-foreground">Documento no válido como factura · KIOSKO NEXUS</p>
        </CardContent>
      </Card>
    </div>
  );
}
