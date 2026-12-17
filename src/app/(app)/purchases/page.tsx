import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList, Plus, Scale } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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
import { dayBounds, resolveRange } from "@/lib/dates";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { firstParam, pageParam } from "@/lib/search";
import { uuid } from "@/lib/validation/schemas";
import { PurchaseStatusBadge } from "@/modules/purchases/status-badge";
import { orgToday } from "@/server/reports";

export const metadata: Metadata = { title: "Compras" };

const PAGE = 40;

interface PurchaseRow {
  id: string;
  number: number;
  status: "ordered" | "received" | "cancelled";
  invoice_number: string | null;
  due_date: string | null;
  total: number;
  paid_amount: number;
  balance: number;
  created_at: string;
  suppliers: { name: string } | null;
}

export default async function PurchasesPage({ searchParams }: PageProps<"/purchases">) {
  const ctx = await requireOrg();
  if (!can(ctx, "purchases:manage") && !can(ctx, "finance:view")) redirect(`${homePath(ctx)}?denied=1`);
  const manage = can(ctx, "purchases:manage");
  const sp = await searchParams;
  const today = orgToday(ctx);
  const range = resolveRange({ period: firstParam(sp.period) ?? "30d", from: firstParam(sp.from), to: firstParam(sp.to) }, today);
  const status = firstParam(sp.status) ?? "";
  const pay = firstParam(sp.pay) ?? "";
  const supplierParam = firstParam(sp.supplier) ?? "";
  const supplier = uuid.safeParse(supplierParam).success ? supplierParam : "";
  const page = pageParam(sp.page);
  const pending = pay === "pending";
  const { start, end } = dayBounds(range.from, range.to);

  let query = ctx.supabase
    .from("purchases")
    .select("id, number, status, invoice_number, due_date, total, paid_amount, balance, created_at, suppliers(name)", { count: "exact" })
    .eq("org_id", ctx.org.id);
  // "Con deuda" muestra todo lo pendiente, sin importar la fecha.
  if (pending) query = query.gt("balance", 0);
  else query = query.gte("created_at", start).lt("created_at", end);
  if (status === "ordered" || status === "received" || status === "cancelled") query = query.eq("status", status);
  if (supplier) query = query.eq("supplier_id", supplier);

  let periodQuery = ctx.supabase.from("purchases").select("total, paid_amount").eq("org_id", ctx.org.id).neq("status", "cancelled").gte("created_at", start).lt("created_at", end);
  let debtQuery = ctx.supabase.from("purchases").select("balance, due_date").eq("org_id", ctx.org.id).gt("balance", 0);
  if (supplier) {
    periodQuery = periodQuery.eq("supplier_id", supplier);
    debtQuery = debtQuery.eq("supplier_id", supplier);
  }

  const [{ data, count }, { data: periodRows }, { data: debtRows }, { data: suppliers }] = await Promise.all([
    query.order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
    periodQuery.limit(20000),
    debtQuery.limit(20000),
    ctx.supabase.from("suppliers").select("id, name").eq("org_id", ctx.org.id).order("name"),
  ]);
  const rows = (data ?? []) as unknown as PurchaseRow[];
  const bought = ((periodRows ?? []) as { total: number; paid_amount: number }[]).reduce((a, r) => ({ total: a.total + Number(r.total), n: a.n + 1 }), { total: 0, n: 0 });
  const debts = (debtRows ?? []) as { balance: number; due_date: string | null }[];
  const debt = debts.reduce((s, r) => s + Number(r.balance), 0);
  const overdue = debts.filter((r) => r.due_date && r.due_date < today).reduce((s, r) => s + Number(r.balance), 0);

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Compras"
        description="Mercadería que te entregan los proveedores, lo que pagaste y lo que les debés."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/purchases/costs">
                <Scale /> Comparar costos
              </Link>
            </Button>
            {manage ? (
              <Button asChild>
                <Link href={`/purchases/new${supplier ? `?supplier=${supplier}` : ""}`}>
                  <Plus /> Nueva compra
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Comprado" value={formatMoney(bought.total, { compact: true })} hint={range.label} accent />
        <StatCard label="Compras" value={String(bought.n)} hint={range.label} />
        <StatCard label="Deuda con proveedores" value={formatMoney(debt, { compact: true })} tone={debt > 0 ? "warning" : "default"} href="/purchases?pay=pending" hint="Total pendiente de pago" />
        <StatCard label="Deuda vencida" value={formatMoney(overdue, { compact: true })} tone={overdue > 0 ? "danger" : "default"} hint="Con fecha de pago ya pasada" />
      </div>

      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-end gap-2 border-b border-border p-4">
          {!pending ? <PeriodFilter basePath="/purchases" range={range} extra={{ status: status || undefined, supplier: supplier || undefined }} /> : null}
          <FilterForm action="/purchases" className="flex flex-wrap items-end gap-2">
            {!pending ? <input type="hidden" name="period" value={range.key} /> : null}
            {!pending && range.key === "custom" ? (
              <>
                <input type="hidden" name="from" value={range.from} />
                <input type="hidden" name="to" value={range.to} />
              </>
            ) : null}
            <NativeSelect name="supplier" defaultValue={supplier} aria-label="Proveedor" className="min-w-44">
              <option value="">Todos los proveedores</option>
              {((suppliers ?? []) as { id: string; name: string }[]).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
            <NativeSelect name="status" defaultValue={status} aria-label="Estado" className="min-w-36">
              <option value="">Todos los estados</option>
              <option value="received">Recibidas</option>
              <option value="ordered">Pedidos pendientes</option>
              <option value="cancelled">Canceladas</option>
            </NativeSelect>
            <NativeSelect name="pay" defaultValue={pay} aria-label="Pago" className="min-w-36">
              <option value="">Pagadas y a deber</option>
              <option value="pending">Solo con deuda (todas las fechas)</option>
            </NativeSelect>
          </FilterForm>
        </div>
        <CardContent className="px-0">
          {rows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={ClipboardList}
                title={pending ? "No le debés nada a los proveedores" : "No hay compras con esos filtros"}
                description={pending ? "Todas las compras están pagadas." : "Cambiá el período o registrá una compra."}
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Compra</TableHead>
                  <TableHead>Proveedor</TableHead>
                  <TableHead className="hidden md:table-cell">Fecha</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="pr-5 text-right">Debe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => {
                  const late = Number(p.balance) > 0 && p.due_date && p.due_date < today;
                  return (
                    <TableRow key={p.id} className={p.status === "cancelled" ? "opacity-60" : ""}>
                      <TableCell className="pl-5">
                        <Link href={`/purchases/${p.id}`} className="font-medium hover:underline">
                          #{p.number}
                        </Link>
                        <PurchaseStatusBadge status={p.status} className="ml-2" />
                        {p.invoice_number ? <span className="block text-xs text-muted-foreground">Comp. {p.invoice_number}</span> : null}
                      </TableCell>
                      <TableCell className="text-sm">{p.suppliers?.name ?? "—"}</TableCell>
                      <TableCell className="hidden text-xs text-muted-foreground tabular md:table-cell">{formatDateTime(p.created_at)}</TableCell>
                      <TableCell className="text-right font-medium tabular">{formatMoney(p.total)}</TableCell>
                      <TableCell className="pr-5 text-right tabular">
                        {Number(p.balance) > 0 ? (
                          <>
                            <span className={late ? "font-medium text-destructive" : "font-medium text-warning"}>{formatMoney(p.balance)}</span>
                            {p.due_date ? <span className="block text-xs text-muted-foreground">{late ? "Venció" : "Vence"} {formatDate(p.due_date)}</span> : null}
                          </>
                        ) : p.status === "cancelled" ? (
                          "—"
                        ) : (
                          <Badge variant="success">Pagada</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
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
              basePath="/purchases"
              params={{
                period: pending ? undefined : range.key,
                from: !pending && range.key === "custom" ? range.from : undefined,
                to: !pending && range.key === "custom" ? range.to : undefined,
                status: status || undefined,
                supplier: supplier || undefined,
                pay: pay || undefined,
              }}
            />
          </div>
        ) : null}
      </Card>
    </div>
  );
}
