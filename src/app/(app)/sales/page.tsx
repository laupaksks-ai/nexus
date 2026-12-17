import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Receipt, Search, ShoppingCart } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { homePath, requireOrg } from "@/lib/auth/session";
import { resolveRange } from "@/lib/dates";
import { formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { firstParam, pageParam } from "@/lib/search";
import { getPeopleNames } from "@/server/people";
import { orgToday } from "@/server/reports";

export const metadata: Metadata = { title: "Ventas" };

const PAGE = 40;

interface SaleRow {
  id: string;
  number: number;
  status: "completed" | "cancelled";
  total: number;
  gross_profit: number;
  items_count: number;
  created_by: string | null;
  created_at: string;
  customers: { name: string } | null;
  sale_payments: { amount: number; payment_methods: { name: string } | null }[];
}

export default async function SalesPage({ searchParams }: PageProps<"/sales">) {
  const ctx = await requireOrg();
  if (!can(ctx, "pos:sell") && !can(ctx, "sales:view_all")) redirect(`${homePath(ctx)}?denied=1`);
  const sp = await searchParams;
  const range = resolveRange({ period: firstParam(sp.period) ?? "today", from: firstParam(sp.from), to: firstParam(sp.to) }, orgToday(ctx));
  const status = firstParam(sp.status) ?? "";
  const numberQ = (firstParam(sp.n) ?? "").replace(/\D/g, "").slice(0, 9);
  const page = pageParam(sp.page);
  const viewAll = can(ctx, "sales:view_all");
  const viewCost = can(ctx, "products:view_cost");

  let query = ctx.supabase
    .from("sales")
    .select("id, number, status, total, gross_profit, items_count, created_by, created_at, customers(name), sale_payments(amount, payment_methods(name))", { count: "exact" })
    .eq("org_id", ctx.org.id);
  if (numberQ) query = query.eq("number", Number(numberQ));
  else query = query.gte("local_date", range.from).lte("local_date", range.to);
  if (status === "completed" || status === "cancelled") query = query.eq("status", status);

  // Totales del período (las mismas reglas de visibilidad que la lista).
  let totalsQuery = ctx.supabase.from("sales").select("total, gross_profit").eq("org_id", ctx.org.id).eq("status", "completed").gte("local_date", range.from).lte("local_date", range.to);
  if (numberQ) totalsQuery = totalsQuery.eq("number", Number(numberQ));

  const [{ data, count }, { data: totalsRows }] = await Promise.all([query.order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1), totalsQuery.limit(20000)]);
  const rows = (data ?? []) as unknown as SaleRow[];
  const people = await getPeopleNames(ctx, rows.map((r) => r.created_by));
  const sum = ((totalsRows ?? []) as { total: number; gross_profit: number }[]).reduce((a, r) => ({ total: a.total + Number(r.total), profit: a.profit + Number(r.gross_profit), n: a.n + 1 }), { total: 0, profit: 0, n: 0 });

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Ventas"
        description={viewAll ? "Todas las ventas del comercio, con medio de pago y quién las registró." : "Tus ventas registradas."}
        actions={
          can(ctx, "pos:sell") ? (
            <Button asChild>
              <Link href="/pos">
                <ShoppingCart /> Nueva venta
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Facturado" value={formatMoney(sum.total, { compact: true })} hint={range.label} accent />
        <StatCard label="Ventas" value={formatNumber(sum.n, 0)} />
        <StatCard label="Ticket promedio" value={sum.n ? formatMoney(sum.total / sum.n, { compact: true }) : "—"} />
        {viewCost ? <StatCard label="Ganancia bruta" value={formatMoney(sum.profit, { compact: true })} tone={sum.profit > 0 ? "success" : "default"} /> : null}
      </div>

      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-end gap-2 border-b border-border p-4">
          <PeriodFilter basePath="/sales" range={range} extra={{ status: status || undefined }} />
          <FilterForm action="/sales" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="period" value={range.key} />
            {range.key === "custom" ? (
              <>
                <input type="hidden" name="from" value={range.from} />
                <input type="hidden" name="to" value={range.to} />
              </>
            ) : null}
            <NativeSelect name="status" defaultValue={status} aria-label="Estado" className="min-w-36">
              <option value="">Todas</option>
              <option value="completed">Completadas</option>
              <option value="cancelled">Anuladas</option>
            </NativeSelect>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="n" defaultValue={numberQ} inputMode="numeric" placeholder="N.º de venta" aria-label="Número de venta" className="w-36 pl-9" />
            </div>
          </FilterForm>
        </div>
        <CardContent className="px-0">
          {rows.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={Receipt} title="No hay ventas con esos filtros" description="Cambiá el período o registrá una venta en el punto de venta." />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Venta</TableHead>
                  <TableHead>Fecha</TableHead>
                  <TableHead className="hidden md:table-cell">Pago</TableHead>
                  <TableHead className="hidden lg:table-cell">Vendedor</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  {viewCost ? <TableHead className="hidden pr-5 text-right sm:table-cell">Ganancia</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.id} className={s.status === "cancelled" ? "opacity-60" : ""}>
                    <TableCell className="pl-5">
                      <Link href={`/sales/${s.id}`} className="font-medium hover:underline">
                        #{s.number}
                      </Link>
                      {s.status === "cancelled" ? (
                        <Badge variant="destructive" className="ml-2">
                          Anulada
                        </Badge>
                      ) : null}
                      <span className="block text-xs text-muted-foreground">
                        {formatNumber(Number(s.items_count), 3)} ítems{s.customers ? ` · ${s.customers.name}` : ""}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground tabular">{formatDateTime(s.created_at)}</TableCell>
                    <TableCell className="hidden text-sm md:table-cell">{s.sale_payments.map((p) => p.payment_methods?.name).filter(Boolean).join(" + ")}</TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{s.created_by ? people.get(s.created_by) ?? "—" : "—"}</TableCell>
                    <TableCell className={`text-right font-medium tabular ${s.status === "cancelled" ? "line-through" : ""}`}>{formatMoney(s.total)}</TableCell>
                    {viewCost ? (
                      <TableCell className="hidden pr-5 text-right tabular text-success sm:table-cell">{s.status === "completed" ? formatMoney(s.gross_profit) : "—"}</TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
        {count ? (
          <div className="border-t border-border py-3">
            <Pagination
              page={page}
              pageSize={PAGE}
              total={count}
              basePath="/sales"
              params={{ period: range.key, from: range.key === "custom" ? range.from : undefined, to: range.key === "custom" ? range.to : undefined, status: status || undefined, n: numberQ || undefined }}
            />
          </div>
        ) : null}
      </Card>
    </div>
  );
}
