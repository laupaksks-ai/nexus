import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PrintButton } from "@/components/shared/print-button";
import { can } from "@/lib/auth/permissions";
import { homePath, requireOrg } from "@/lib/auth/session";
import { formatDate, formatDateTime, formatMoney, formatQty } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { CancelPurchaseDialog, PaySupplierDialog, ReceivePurchaseDialog } from "@/modules/purchases/purchase-actions";
import { PurchaseStatusBadge } from "@/modules/purchases/status-badge";
import { getPeopleNames } from "@/server/people";
import { orgToday } from "@/server/reports";
import type { PaymentKind, ProductUnit } from "@/types/domain";

export const metadata: Metadata = { title: "Compra" };

interface Detail {
  id: string;
  number: number;
  status: "ordered" | "received" | "cancelled";
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  total: number;
  paid_amount: number;
  balance: number;
  notes: string | null;
  received_at: string | null;
  received_by: string | null;
  created_by: string | null;
  created_at: string;
  suppliers: { id: string; name: string; phone: string | null } | null;
  purchase_items: { id: string; quantity: number; unit_cost: number; line_total: number; lot_code: string | null; expires_on: string | null; products: { id: string; name: string; unit: ProductUnit } | null }[];
  supplier_payments: { id: string; amount: number; paid_on: string; notes: string | null; created_by: string | null; created_at: string; cash_session_id: string | null; payment_methods: { name: string } | null }[];
}

export default async function PurchasePage({ params }: PageProps<"/purchases/[id]">) {
  const ctx = await requireOrg();
  if (!can(ctx, "purchases:manage") && !can(ctx, "finance:view")) redirect(`${homePath(ctx)}?denied=1`);
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const manage = can(ctx, "purchases:manage");

  const { data } = await ctx.supabase
    .from("purchases")
    .select(
      "id, number, status, invoice_number, invoice_date, due_date, total, paid_amount, balance, notes, received_at, received_by, created_by, created_at, suppliers(id, name, phone), purchase_items(id, quantity, unit_cost, line_total, lot_code, expires_on, products(id, name, unit)), supplier_payments(id, amount, paid_on, notes, created_by, created_at, cash_session_id, payment_methods(name))",
    )
    .eq("org_id", ctx.org.id)
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const p = data as unknown as Detail;
  const balance = Number(p.balance);
  const payments = [...p.supplier_payments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const people = await getPeopleNames(ctx, [p.created_by, p.received_by, ...payments.map((x) => x.created_by)]);
  const late = balance > 0 && p.due_date && p.due_date < orgToday(ctx);

  let methods: { id: string; name: string; kind: PaymentKind }[] = [];
  let sessions: { id: string; label: string }[] = [];
  if (manage && balance > 0) {
    const [{ data: m }, { data: s }] = await Promise.all([
      ctx.supabase.from("payment_methods").select("id, name, kind").eq("org_id", ctx.org.id).eq("active", true).order("sort_order"),
      ctx.supabase.from("cash_sessions").select("id, number, cash_registers(name)").eq("org_id", ctx.org.id).eq("status", "open").order("opened_at"),
    ]);
    methods = (m ?? []) as typeof methods;
    sessions = ((s ?? []) as unknown as { id: string; number: number; cash_registers: { name: string } | null }[]).map((x) => ({ id: x.id, label: `${x.cash_registers?.name ?? "Caja"} · turno #${x.number}` }));
  }

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href="/purchases" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Compras
        </Link>
        <div className="flex flex-wrap gap-2">
          {manage && p.status === "ordered" ? <ReceivePurchaseDialog purchaseId={p.id} /> : null}
          {manage && p.status === "ordered" && Number(p.paid_amount) === 0 ? <CancelPurchaseDialog purchaseId={p.id} /> : null}
          {manage && balance > 0 ? <PaySupplierDialog purchaseId={p.id} balance={balance} methods={methods} sessions={sessions} /> : null}
          <PrintButton label="Imprimir" />
        </div>
      </div>

      <Card>
        <CardHeader>
          <div className="min-w-0">
            <CardTitle className="flex flex-wrap items-center gap-2 text-xl">
              Compra #{p.number} <PurchaseStatusBadge status={p.status} />
            </CardTitle>
            <CardDescription>
              {p.suppliers ? (
                <Link href={`/purchases?supplier=${p.suppliers.id}&pay=pending`} className="text-primary underline underline-offset-2">
                  {p.suppliers.name}
                </Link>
              ) : (
                "—"
              )}
              {p.invoice_number ? ` · Comprobante ${p.invoice_number}` : ""}
              {p.invoice_date ? ` del ${formatDate(p.invoice_date)}` : ""}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4">
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">Total</dt>
              <dd className="text-lg font-semibold tabular">{formatMoney(p.total)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Pagado</dt>
              <dd className="text-lg font-semibold tabular">{formatMoney(p.paid_amount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Queda a deber</dt>
              <dd className={`text-lg font-semibold tabular ${balance > 0 ? (late ? "text-destructive" : "text-warning") : "text-success"}`}>{formatMoney(balance)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Vencimiento del pago</dt>
              <dd className="text-lg font-semibold">{p.due_date ? formatDate(p.due_date) : "—"}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted-foreground">
            Registrada el {formatDateTime(p.created_at)} por {p.created_by ? people.get(p.created_by) ?? "—" : "—"}.
            {p.received_at ? ` Recibida el ${formatDateTime(p.received_at)} por ${p.received_by ? people.get(p.received_by) ?? "—" : "—"}.` : p.status === "ordered" ? " Todavía no se recibió: el stock no cambió." : ""}
          </p>
          {p.notes ? <p className="whitespace-pre-line rounded-lg bg-muted/50 p-3 text-sm">{p.notes}</p> : null}
        </CardContent>
      </Card>

      <Card className="gap-0 py-0">
        <CardHeader className="py-4">
          <CardTitle>Productos</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Producto</TableHead>
                <TableHead className="text-right">Cantidad</TableHead>
                <TableHead className="text-right">Costo</TableHead>
                <TableHead className="pr-5 text-right">Subtotal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.purchase_items.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="pl-5">
                    {i.products ? (
                      <Link href={`/products/${i.products.id}`} className="font-medium hover:underline">
                        {i.products.name}
                      </Link>
                    ) : (
                      "—"
                    )}
                    {i.lot_code || i.expires_on ? (
                      <span className="block text-xs text-muted-foreground">
                        {[i.lot_code ? `Lote ${i.lot_code}` : null, i.expires_on ? `Vence ${formatDate(i.expires_on)}` : null].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular">{formatQty(i.quantity, i.products?.unit ?? "unit")}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(i.unit_cost)}</TableCell>
                  <TableCell className="pr-5 text-right font-medium tabular">{formatMoney(i.line_total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="gap-0 py-0">
        <CardHeader className="py-4">
          <CardTitle>Pagos</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          {payments.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-muted-foreground">Todavía no se registraron pagos.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Fecha</TableHead>
                  <TableHead>Medio</TableHead>
                  <TableHead className="hidden sm:table-cell">Registró</TableHead>
                  <TableHead className="pr-5 text-right">Importe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payments.map((x) => (
                  <TableRow key={x.id}>
                    <TableCell className="pl-5 text-sm tabular">
                      {formatDate(x.paid_on)}
                      {x.notes ? <span className="block text-xs text-muted-foreground">{x.notes}</span> : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {x.payment_methods?.name ?? "—"}
                      {x.cash_session_id ? <span className="block text-xs text-muted-foreground">Salió de la caja</span> : null}
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">{x.created_by ? people.get(x.created_by) ?? "—" : "—"}</TableCell>
                    <TableCell className="pr-5 text-right font-medium tabular">{formatMoney(x.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
