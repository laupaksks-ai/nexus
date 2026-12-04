import Link from "next/link";
import type { Metadata } from "next";
import { Download, Plus, ShoppingCart } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate, formatMoney, formatNumber, formatPercent, PAYMENT_METHOD_LABELS } from "@/lib/format";
import { NewSaleDialog } from "@/modules/sales/new-sale-dialog";
import { SaleDetailDialog, type SaleDetail } from "@/modules/sales/sale-detail-dialog";
import { customerOptions, productOptions } from "@/server/lookups";
import { loadDataset } from "@/server/dataset";

export const metadata: Metadata = { title: "Ventas" };
const PAGE_SIZE = 25;
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const from = isDate(sp.from) ? sp.from : undefined;
  const to = isDate(sp.to) ? sp.to : undefined;
  const status = sp.status === "voided" ? "voided" : sp.status === "all" ? "all" : "completed";
  const page = Math.max(1, Number(sp.page) || 1);
  const saleId = typeof sp.sale === "string" && /^[0-9a-f-]{36}$/i.test(sp.sale) ? sp.sale : null;

  let query = ctx.supabase
    .from("sales")
    .select("id, number, sale_date, status, total, cost_total, payment_method, customers(id, name)", { count: "exact" })
    .eq("org_id", ctx.org.id);
  if (from) query = query.gte("sale_date", from);
  if (to) query = query.lte("sale_date", to);
  if (status !== "all") query = query.eq("status", status);
  const offset = (page - 1) * PAGE_SIZE;

  const [{ data: sales, count, error }, products, customers, detail] = await Promise.all([
    query.order("sale_date", { ascending: false }).order("number", { ascending: false }).range(offset, offset + PAGE_SIZE - 1),
    productOptions(ctx),
    customerOptions(ctx),
    saleId
      ? ctx.supabase
          .from("sales")
          .select("id, number, sale_date, status, subtotal, discount, total, cost_total, payment_method, notes, customers(id, name), sale_items(description, quantity, unit_price, line_total)")
          .eq("org_id", ctx.org.id)
          .eq("id", saleId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (error) throw error;

  // Aggregates for the filtered set (completed only), from the paginated dataset
  const ds = await loadDataset(ctx);
  const agg = ds.sales.filter((x) => x.status === "completed" && (!from || x.sale_date >= from) && (!to || x.sale_date <= to));
  const totalAmount = agg.reduce((a, x) => a + x.total, 0);
  const totalCost = agg.reduce((a, x) => a + x.cost_total, 0);
  const money = (n: number) => formatMoney(n, ctx.org.currency);

  const d = detail.data as Record<string, unknown> | null;
  const saleDetail: SaleDetail | null = d
    ? {
        id: d.id as string,
        number: d.number as number,
        sale_date: d.sale_date as string,
        status: d.status as SaleDetail["status"],
        subtotal: Number(d.subtotal),
        discount: Number(d.discount),
        total: Number(d.total),
        cost_total: Number(d.cost_total),
        payment_method: d.payment_method as string | null,
        notes: d.notes as string | null,
        customer: d.customers as SaleDetail["customer"],
        items: (d.sale_items as SaleDetail["items"]).map((i) => ({ ...i, quantity: Number(i.quantity), unit_price: Number(i.unit_price), line_total: Number(i.line_total) })),
      }
    : null;

  const newSale = can(ctx.role, "sales:create") ? (
    <NewSaleDialog
      products={products}
      customers={customers}
      currency={ctx.org.currency}
      trigger={
        <Button>
          <Plus /> Nueva venta
        </Button>
      }
    />
  ) : null;

  const exportParams = new URLSearchParams(Object.entries({ from, to }).filter(([, v]) => v) as [string, string][]);

  return (
    <>
      <PageHeader
        title="Ventas"
        description="Cada venta descuenta stock y registra su ingreso automáticamente."
        actions={
          <>
            <Button asChild variant="outline">
              <a href={`/api/reports/sales?${exportParams.toString()}`}>
                <Download /> Exportar CSV
              </a>
            </Button>
            {newSale}
          </>
        }
      />
      <section className="grid gap-4 sm:grid-cols-3">
        <StatCard accent label="Total vendido" value={money(totalAmount)} hint={from || to ? "en el rango filtrado" : "últimos 36 meses"} />
        <StatCard label="Ventas" value={formatNumber(agg.length)} hint={agg.length ? `Ticket prom. ${money(totalAmount / agg.length)}` : undefined} />
        <StatCard label="Margen bruto" value={totalAmount > 0 ? formatPercent((totalAmount - totalCost) / totalAmount) : "—"} hint={`Ganancia bruta ${money(totalAmount - totalCost)}`} />
      </section>

      <Card className="mt-4">
        <CardHeader>
          <form action="/sales" className="grid w-full gap-2 sm:grid-cols-[160px_160px_180px_auto]">
            <Input type="date" name="from" defaultValue={from} aria-label="Desde" />
            <Input type="date" name="to" defaultValue={to} aria-label="Hasta" />
            <NativeSelect name="status" defaultValue={status} aria-label="Estado">
              <option value="completed">Completadas</option>
              <option value="voided">Anuladas</option>
              <option value="all">Todas</option>
            </NativeSelect>
            <Button type="submit" variant="secondary">
              Filtrar
            </Button>
          </form>
        </CardHeader>
        {(sales ?? []).length === 0 ? (
          <CardContent>
            <EmptyState icon={ShoppingCart} title="Sin ventas" description="Registrá una venta para descontar stock y generar ingresos automáticamente." action={newSale} />
          </CardContent>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">N.º</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead className="hidden md:table-cell">Medio</TableHead>
                  <TableHead className="pr-5 text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(sales ?? []).map((s) => {
                  const customer = s.customers as unknown as { id: string; name: string } | null;
                  const params = new URLSearchParams(Object.entries({ from, to, status: status !== "completed" ? status : undefined, page: page > 1 ? String(page) : undefined }).filter(([, v]) => v) as [string, string][]);
                  params.set("sale", s.id);
                  return (
                    <TableRow key={s.id}>
                      <TableCell className="pl-5">
                        <Link href={`/sales?${params.toString()}`} scroll={false} className="font-medium hover:text-primary">
                          #{s.number}
                        </Link>
                        {s.status === "voided" ? <Badge variant="destructive" className="ml-2">Anulada</Badge> : null}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(s.sale_date)}</TableCell>
                      <TableCell>{customer ? <Link href={`/customers/${customer.id}`} className="hover:text-primary">{customer.name}</Link> : <span className="text-muted-foreground">Consumidor final</span>}</TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">{s.payment_method ? PAYMENT_METHOD_LABELS[s.payment_method] : "—"}</TableCell>
                      <TableCell className="pr-5 text-right font-medium tabular">{money(Number(s.total))}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/sales" params={{ from, to, status: status !== "completed" ? status : undefined }} />
          </>
        )}
      </Card>
      {saleDetail ? <SaleDetailDialog key={saleDetail.id + saleDetail.status} sale={saleDetail} currency={ctx.org.currency} canVoid={can(ctx.role, "sales:void")} /> : null}
    </>
  );
}
