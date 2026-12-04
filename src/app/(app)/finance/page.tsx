import Link from "next/link";
import type { Metadata } from "next";
import { Download, Plus, Receipt, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarList } from "@/components/charts/bar-list";
import { CashflowChart } from "@/components/charts/cashflow-chart";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatCard } from "@/components/shared/stat-card";
import { monthKey } from "@/lib/analytics/dates";
import { categoryBreakdown, monthlySeries } from "@/lib/analytics/kpis";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate, formatMoney, formatPercent, PAYMENT_METHOD_LABELS } from "@/lib/format";
import { transactionFiltersSchema } from "@/lib/validation/schemas";
import { CategoriesDialog } from "@/modules/finance/categories-dialog";
import { FinanceFilters } from "@/modules/finance/filters";
import { listCategories, listTransactions, PAGE_SIZE, transactionTotals } from "@/modules/finance/queries";
import { TransactionRowActions } from "@/modules/finance/row-actions";
import { TransactionFormDialog } from "@/modules/finance/transaction-form-dialog";
import { customerOptions } from "@/server/lookups";
import { loadDataset } from "@/server/dataset";

export const metadata: Metadata = { title: "Finanzas" };

export default async function FinancePage({ searchParams }: PageProps<"/finance">) {
  const ctx = await requireOrg();
  const filters = transactionFiltersSchema.parse(await searchParams);
  const { page, ...rest } = filters;
  const [{ rows, total }, totals, categories, customers, ds] = await Promise.all([
    listTransactions(ctx, filters),
    transactionTotals(ctx, rest),
    listCategories(ctx),
    customerOptions(ctx),
    loadDataset(ctx),
  ]);
  const money = (n: number) => formatMoney(n, ctx.org.currency);
  const canManage = can(ctx.role, "transactions:manage");
  const net = totals.income - totals.expense;
  const series = monthlySeries(ds.transactions, ds.sales, monthKey(ds.today), 12);
  const rangeForBreakdown = { from: rest.from ?? `${monthKey(ds.today)}-01`, to: rest.to ?? ds.today };
  const expenseByCat = categoryBreakdown(ds.transactions, ds.categories, "expense", rangeForBreakdown).slice(0, 6);
  const exportParams = new URLSearchParams(Object.entries(rest).filter(([, v]) => v) as [string, string][]);
  const hasFilters = Object.values(rest).some(Boolean);

  const newButton = (
    <TransactionFormDialog
      autoOpenParam
      categories={categories}
      customers={customers}
      trigger={
        <Button>
          <Plus /> Nuevo movimiento
        </Button>
      }
    />
  );

  return (
    <>
      <PageHeader
        title="Finanzas"
        description="Ingresos, egresos y resultado. Las ventas generan sus ingresos automáticamente."
        actions={
          <>
            {can(ctx.role, "categories:manage") ? <CategoriesDialog categories={categories} /> : null}
            <Button asChild variant="outline">
              <a href={`/api/reports/transactions?${exportParams.toString()}`}>
                <Download /> Exportar CSV
              </a>
            </Button>
            {newButton}
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-3">
        <StatCard label={hasFilters ? "Ingresos (filtro)" : "Ingresos (histórico)"} value={money(totals.income)} icon={Wallet} />
        <StatCard label={hasFilters ? "Egresos (filtro)" : "Egresos (histórico)"} value={money(totals.expense)} icon={Receipt} />
        <StatCard accent label="Resultado" value={money(net)} hint={totals.income > 0 ? `Margen ${formatPercent(net / totals.income)}` : undefined} />
      </section>

      <section className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>Flujo mensual</CardTitle>
              <CardDescription>Últimos 12 meses</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <CashflowChart data={series} currency={ctx.org.currency} height={260} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Gastos por categoría</CardTitle>
              <CardDescription>
                {formatDate(rangeForBreakdown.from)} – {formatDate(rangeForBreakdown.to)}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <BarList items={expenseByCat.map((c) => ({ key: c.categoryId ?? "none", label: c.name, value: c.total, hint: `${formatPercent(c.share)} del total` }))} format={money} />
          </CardContent>
        </Card>
      </section>

      <Card className="mt-4">
        <CardHeader className="flex-col items-stretch">
          <CardTitle>Movimientos</CardTitle>
          <FinanceFilters categories={categories} values={rest} />
        </CardHeader>
        {rows.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={Wallet}
              title={hasFilters ? "Sin resultados" : "Todavía no hay movimientos"}
              description={hasFilters ? "Probá con otros filtros." : "Registrá tu primer ingreso o gasto para empezar a ver tus finanzas."}
              action={hasFilters ? undefined : newButton}
            />
          </CardContent>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Fecha</TableHead>
                  <TableHead>Descripción</TableHead>
                  <TableHead>Categoría</TableHead>
                  <TableHead className="hidden md:table-cell">Medio</TableHead>
                  <TableHead className="text-right">Importe</TableHead>
                  <TableHead className="w-24 pr-5" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell className="pl-5 text-muted-foreground">{formatDate(t.occurred_on)}</TableCell>
                    <TableCell className="max-w-72">
                      <span className="block truncate">{t.description ?? "—"}</span>
                      {t.customers ? <span className="text-xs text-muted-foreground">{t.customers.name}</span> : null}
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-2">
                        {t.categories?.name ?? <span className="text-muted-foreground">Sin categoría</span>}
                        {t.sale_id ? <Badge variant="info">Venta</Badge> : null}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{t.payment_method ? PAYMENT_METHOD_LABELS[t.payment_method] : "—"}</TableCell>
                    <TableCell className={`text-right font-medium tabular ${t.type === "income" ? "text-success" : "text-foreground"}`}>
                      {t.type === "income" ? "+" : "−"}
                      {money(t.amount)}
                    </TableCell>
                    <TableCell className="pr-5">
                      {t.sale_id ? (
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/sales?sale=${t.sale_id}`}>Ver venta</Link>
                        </Button>
                      ) : canManage ? (
                        <TransactionRowActions transaction={t} categories={categories} customers={customers} />
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/finance" params={rest} />
          </>
        )}
      </Card>
    </>
  );
}
