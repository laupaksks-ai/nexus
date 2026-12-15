import Link from "next/link";
import type { Metadata } from "next";
import { Download, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatTile } from "@/components/shared/stat-tile";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { formatDateIn, formatMoney } from "@/lib/format";
import { voidExpenseAction } from "@/modules/finance/actions";
import { ExpenseDialog } from "@/modules/finance/expense-dialog";
import { periodParams, resolvePeriod } from "@/modules/finance/period";
import { PeriodFilter } from "@/modules/finance/period-filter";
import { getActiveMethods, isCashOpen } from "@/modules/finance/queries";
import { EXPENSE_CATEGORIES, EXPENSE_CATEGORY_LABELS, SCOPE_LABELS, type ExpenseCategory } from "@/modules/finance/schema";
import { VoidButton } from "@/modules/finance/void-button";

export const metadata: Metadata = { title: "Gastos" };
const PAGE_SIZE = 30;

export default async function ExpensesPage({ searchParams }: PageProps<"/finance/expenses">) {
  const ctx = await requireTenant(["expenses:write", "finance:read"]);
  const sp = await searchParams;
  const tz = ctx.tenant.timezone;
  const period = resolvePeriod(sp, tz);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const category = EXPENSE_CATEGORIES.includes(sp.category as ExpenseCategory) ? (sp.category as ExpenseCategory) : "";
  const scope = sp.scope === "business" || sp.scope === "personal" ? sp.scope : "";
  const canWrite = can(ctx.role, "expenses:write") && ctx.access === "full";

  let query = ctx.supabase
    .from("expenses")
    .select("id, category, scope, description, amount, spent_at, voided_at, void_reason, purchase_id, payment_methods(name), suppliers(name), purchases(number)", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id)
    .gte("spent_at", period.fromIso)
    .lt("spent_at", period.toIso)
    .order("spent_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (category) query = query.eq("category", category);
  if (scope) query = query.eq("scope", scope);

  const [{ data: rows, count, error }, methods, cashOpen, { data: suppliers }, breakdown] = await Promise.all([
    query,
    canWrite ? getActiveMethods(ctx) : Promise.resolve([]),
    canWrite ? isCashOpen(ctx) : Promise.resolve(false),
    canWrite ? ctx.supabase.from("suppliers").select("id, name").eq("tenant_id", ctx.tenant.id).is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
    can(ctx.role, "finance:read")
      ? ctx.supabase.rpc("finance_breakdown", { p_tenant: ctx.tenant.id, p_from: period.fromIso, p_to: period.toIso })
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (error) throw error;
  if (breakdown.error) throw breakdown.error;

  const byCategory = ((breakdown.data as { expenses_by_category?: { category: ExpenseCategory; scope: string; amount: number }[] } | null)?.expenses_by_category ?? []).map((r) => ({
    ...r,
    amount: Number(r.amount),
  }));
  const business = byCategory.filter((r) => r.scope === "business").reduce((a, r) => a + r.amount, 0);
  const personal = byCategory.filter((r) => r.scope === "personal").reduce((a, r) => a + r.amount, 0);
  const keep = { category: category || undefined, scope: scope || undefined };

  return (
    <>
      <PageHeader
        eyebrow="Finanzas"
        title="Gastos"
        description="Egresos del negocio y retiros personales. No se borran: se anulan con motivo."
        actions={
          <div className="flex gap-2">
            {can(ctx.role, "reports:read") ? (
              <Button asChild variant="outline">
                <a href={`/finance/export/expenses?${new URLSearchParams(periodParams(period))}`}>
                  <Download /> CSV
                </a>
              </Button>
            ) : null}
            {canWrite ? <ExpenseDialog methods={methods} suppliers={suppliers ?? []} cashOpen={cashOpen} today={todayIn(tz)} /> : null}
          </div>
        }
      />
      <PeriodFilter basePath="/finance/expenses" period={period} keep={keep} />

      {breakdown.data ? (
        <dl className="mb-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <StatTile label="Gastos del negocio" value={formatMoney(business)} highlight />
          <StatTile label="Personales" value={formatMoney(personal)} />
          {byCategory
            .filter((r) => r.scope === "business")
            .slice(0, 2)
            .map((r) => (
              <StatTile key={r.category} label={EXPENSE_CATEGORY_LABELS[r.category] ?? r.category} value={formatMoney(r.amount)} />
            ))}
        </dl>
      ) : null}

      <FilterForm action="/finance/expenses" className="mb-4 flex flex-wrap gap-2">
        {Object.entries(periodParams(period)).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <NativeSelect name="category" defaultValue={category} aria-label="Categoría" className="w-60">
          <option value="">Todas las categorías</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {EXPENSE_CATEGORY_LABELS[c]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="scope" defaultValue={scope} aria-label="Alcance" className="w-48">
          <option value="">Negocio y personales</option>
          <option value="business">Solo del negocio</option>
          <option value="personal">Solo personales</option>
        </NativeSelect>
      </FilterForm>

      {(rows ?? []).length === 0 ? (
        <EmptyState icon={Wallet} title="Sin gastos en este período" description="Registrá alquiler, servicios, sueldos o retiros para ver la ganancia real." />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Gasto</TableHead>
                <TableHead className="hidden md:table-cell">Medio</TableHead>
                <TableHead className="text-right">Importe</TableHead>
                {canWrite ? <TableHead className="w-10" /> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows!.map((e) => (
                <TableRow key={e.id} className={e.voided_at ? "opacity-60" : ""}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateIn(e.spent_at, tz)}</TableCell>
                  <TableCell>
                    <span className={`font-medium ${e.voided_at ? "line-through" : ""}`}>{e.description}</span>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {EXPENSE_CATEGORY_LABELS[e.category]}
                      {e.scope === "personal" ? <Badge variant="outline">{SCOPE_LABELS.personal}</Badge> : null}
                      {e.suppliers?.name ? <span>· {e.suppliers.name}</span> : null}
                      {e.purchase_id ? (
                        <Link href={`/inventory/purchases/${e.purchase_id}`} className="text-brand hover:underline">
                          · {e.purchases?.number ?? "Compra"}
                        </Link>
                      ) : null}
                    </div>
                    {e.voided_at ? <div className="text-xs text-destructive">Anulado: {e.void_reason}</div> : null}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{e.payment_methods?.name}</TableCell>
                  <TableCell className={`text-right font-medium tabular ${e.voided_at ? "line-through" : ""}`}>{formatMoney(e.amount)}</TableCell>
                  {canWrite ? (
                    <TableCell>
                      {!e.voided_at && !e.purchase_id ? (
                        <VoidButton
                          compact
                          action={voidExpenseAction.bind(null, e.id)}
                          title="Anular gasto"
                          description={`Se anula "${e.description}" por ${formatMoney(e.amount)}. Queda en el historial y la auditoría.`}
                        />
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/finance/expenses" params={{ ...periodParams(period), ...keep }} />
          </div>
        </Card>
      )}
    </>
  );
}
