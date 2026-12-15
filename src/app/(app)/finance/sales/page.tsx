import Link from "next/link";
import type { Metadata } from "next";
import { Download, Plus, ShoppingBag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime, formatMoney } from "@/lib/format";
import { periodParams, resolvePeriod } from "@/modules/finance/period";
import { PeriodFilter } from "@/modules/finance/period-filter";

export const metadata: Metadata = { title: "Ventas" };
const PAGE_SIZE = 30;

export default async function SalesPage({ searchParams }: PageProps<"/finance/sales">) {
  const ctx = await requireTenant(["payments:register", "finance:read"]);
  const sp = await searchParams;
  const tz = ctx.tenant.timezone;
  const period = resolvePeriod(sp, tz);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const canSell = can(ctx.role, "payments:register") && ctx.access === "full";
  const showCosts = can(ctx.role, "finance:read");

  const { data: rows, count, error } = await ctx.supabase
    .from("sales")
    .select("id, number, sold_at, total, cost_total, status, void_reason, customers(full_name), sale_items(description)", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id)
    .gte("sold_at", period.fromIso)
    .lt("sold_at", period.toIso)
    .order("sold_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw error;

  return (
    <>
      <PageHeader
        eyebrow="Finanzas"
        title="Ventas de mostrador"
        description="Accesorios y repuestos vendidos sin orden de reparación. Descuentan stock y quedan cobradas."
        actions={
          <div className="flex gap-2">
            {can(ctx.role, "reports:read") ? (
              <Button asChild variant="outline">
                <a href={`/finance/export/sales?${new URLSearchParams(periodParams(period))}`}>
                  <Download /> CSV
                </a>
              </Button>
            ) : null}
            {canSell ? (
              <Button asChild>
                <Link href="/finance/sales/new">
                  <Plus /> Nueva venta
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />
      <PeriodFilter basePath="/finance/sales" period={period} />

      {(rows ?? []).length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="Sin ventas en este período"
          action={
            canSell ? (
              <Button asChild>
                <Link href="/finance/sales/new">
                  <Plus /> Nueva venta
                </Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Venta</TableHead>
                <TableHead className="hidden md:table-cell">Detalle</TableHead>
                <TableHead className="text-right">Total</TableHead>
                {showCosts ? <TableHead className="hidden text-right sm:table-cell">Margen</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows!.map((s) => {
                const voided = s.status === "voided";
                return (
                  <TableRow key={s.id} className={`relative ${voided ? "opacity-60" : ""}`}>
                    <TableCell>
                      <Link href={`/finance/sales/${s.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                        {s.number}
                      </Link>
                      {voided ? (
                        <Badge variant="outline" className="ml-2">
                          Anulada
                        </Badge>
                      ) : null}
                      <div className="text-xs text-muted-foreground">
                        {formatDateTime(s.sold_at, tz)}
                        {s.customers?.full_name ? ` · ${s.customers.full_name}` : ""}
                      </div>
                    </TableCell>
                    <TableCell className="hidden max-w-[320px] truncate text-muted-foreground md:table-cell">{s.sale_items.map((i) => i.description).join(", ")}</TableCell>
                    <TableCell className={`text-right font-medium tabular ${voided ? "line-through" : ""}`}>{formatMoney(s.total)}</TableCell>
                    {showCosts ? <TableCell className="hidden text-right tabular text-muted-foreground sm:table-cell">{formatMoney(s.total - s.cost_total)}</TableCell> : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/finance/sales" params={periodParams(period)} />
          </div>
        </Card>
      )}
    </>
  );
}
