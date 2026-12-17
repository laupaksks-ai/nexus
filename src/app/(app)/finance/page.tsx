import type { Metadata } from "next";
import Link from "next/link";
import { Landmark } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { resolveRange } from "@/lib/dates";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { FINANCE_SOURCE_LABELS } from "@/lib/labels";
import { firstParam, pageParam } from "@/lib/search";
import { uuid } from "@/lib/validation/schemas";
import { FinanceCategoriesDialog, FinanceMovementDialog, VoidFinanceButton, type FinanceCategory } from "@/modules/finance/finance-forms";
import { getPeopleNames } from "@/server/people";
import { getSalesReport, orgToday } from "@/server/reports";
import type { PaymentKind, SalesReport } from "@/types/domain";

export const metadata: Metadata = { title: "Finanzas" };

const PAGE = 50;

interface MovementRow {
  id: string;
  kind: "income" | "expense";
  amount: number;
  occurred_on: string;
  description: string | null;
  source: string;
  source_id: string | null;
  reverses_id: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_by: string | null;
  finance_categories: { name: string } | null;
  payment_methods: { name: string } | null;
}

function sourceHref(m: MovementRow): string | null {
  if (!m.source_id) return null;
  if (m.source === "sale" || m.source === "sale_cancel") return `/sales/${m.source_id}`;
  return null;
}

export default async function FinancePage({ searchParams }: PageProps<"/finance">) {
  const ctx = await requireOrg("finance:view");
  const manage = can(ctx, "finance:manage");
  const sp = await searchParams;
  const today = orgToday(ctx);
  const range = resolveRange({ period: firstParam(sp.period) ?? "month", from: firstParam(sp.from), to: firstParam(sp.to) }, today);
  const kind = firstParam(sp.kind) ?? "";
  const catParam = firstParam(sp.cat) ?? "";
  const cat = uuid.safeParse(catParam).success ? catParam : "";
  const page = pageParam(sp.page);
  const canReport = can(ctx, "dashboard:view") || can(ctx, "stats:view");

  let list = ctx.supabase
    .from("finance_movements")
    .select("id, kind, amount, occurred_on, description, source, source_id, reverses_id, voided_at, void_reason, created_by, finance_categories(name), payment_methods(name)", { count: "exact" })
    .eq("org_id", ctx.org.id)
    .gte("occurred_on", range.from)
    .lte("occurred_on", range.to);
  if (kind === "income" || kind === "expense") list = list.eq("kind", kind);
  if (cat) list = list.eq("category_id", cat);

  const [{ data, count }, { data: allRows }, { data: categories }, { data: methods }, { data: sessions }, report] = await Promise.all([
    list.order("occurred_on", { ascending: false }).order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1),
    ctx.supabase.from("finance_movements").select("kind, amount, category_id").eq("org_id", ctx.org.id).gte("occurred_on", range.from).lte("occurred_on", range.to).limit(100000),
    ctx.supabase.from("finance_categories").select("id, name, kind, system_key").eq("org_id", ctx.org.id).order("name"),
    manage ? ctx.supabase.from("payment_methods").select("id, name, kind").eq("org_id", ctx.org.id).eq("active", true).order("sort_order") : Promise.resolve({ data: [] }),
    manage ? ctx.supabase.from("cash_sessions").select("id, number, cash_registers(name)").eq("org_id", ctx.org.id).eq("status", "open").order("opened_at") : Promise.resolve({ data: [] }),
    canReport ? getSalesReport(ctx, range.from, range.to).catch(() => null) : Promise.resolve(null as SalesReport | null),
  ]);

  const rows = (data ?? []) as unknown as MovementRow[];
  const cats = (categories ?? []) as FinanceCategory[];
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const people = await getPeopleNames(ctx, rows.map((r) => r.created_by));

  let income = 0;
  let expense = 0;
  const byCat = new Map<string, { kind: "income" | "expense"; total: number }>();
  for (const r of (allRows ?? []) as { kind: "income" | "expense"; amount: number; category_id: string }[]) {
    const a = Number(r.amount);
    if (r.kind === "income") income += a;
    else expense += a;
    const e = byCat.get(r.category_id) ?? { kind: r.kind, total: 0 };
    e.total += a;
    byCat.set(r.category_id, e);
  }
  const expenseCats = [...byCat.entries()].filter(([, v]) => v.kind === "expense" && Math.abs(v.total) >= 0.01).sort((a, b) => b[1].total - a[1].total);
  const incomeCats = [...byCat.entries()].filter(([, v]) => v.kind === "income" && Math.abs(v.total) >= 0.01).sort((a, b) => b[1].total - a[1].total);
  const net = income - expense;
  const operating = report ? report.gross_profit - report.operating_expense_total : null;
  const sessionList = ((sessions ?? []) as unknown as { id: string; number: number; cash_registers: { name: string } | null }[]).map((s) => ({ id: s.id, label: `${s.cash_registers?.name ?? "Caja"} · turno #${s.number}` }));

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Finanzas"
        description="Toda la plata que entra y sale del negocio. Las ventas, los gastos de caja y los pagos a proveedores se registran solos; acá cargás el resto (alquiler, servicios, sueldos, impuestos…)."
        actions={
          manage ? (
            <>
              <FinanceCategoriesDialog categories={cats} />
              <FinanceMovementDialog kind="income" categories={cats} methods={(methods ?? []) as { id: string; name: string; kind: PaymentKind }[]} sessions={sessionList} today={today} />
              <FinanceMovementDialog kind="expense" categories={cats} methods={(methods ?? []) as { id: string; name: string; kind: PaymentKind }[]} sessions={sessionList} today={today} />
            </>
          ) : null
        }
      />

      <div className="flex flex-wrap items-end gap-2">
        <PeriodFilter basePath="/finance" range={range} extra={{ kind: kind || undefined, cat: cat || undefined }} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Ingresos" value={formatMoney(income, { compact: true })} hint={range.label} tone="success" />
        <StatCard label="Egresos" value={formatMoney(expense, { compact: true })} hint={range.label} tone={expense > 0 ? "warning" : "default"} />
        <StatCard label="Ingresos − egresos" value={formatMoney(net, { compact: true, sign: true })} hint="Flujo de dinero del período" tone={net >= 0 ? "success" : "danger"} accent className="col-span-2 lg:col-span-1" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {report ? (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Resultado del negocio</CardTitle>
                <CardDescription>Cuánto ganó el kiosco vendiendo, después de pagar los gastos. La mercadería se cuenta por lo que costó lo vendido, no por lo que compraste.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-2 text-sm">
                <div className="flex justify-between">
                  <dt>Facturación (ventas)</dt>
                  <dd className="tabular">{formatMoney(report.sales_total)}</dd>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <dt>− Costo de la mercadería vendida</dt>
                  <dd className="tabular">{formatMoney(report.cost_total)}</dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2 font-medium">
                  <dt>Ganancia bruta {report.sales_total > 0 ? <span className="font-normal text-muted-foreground">({formatPercent((report.gross_profit / report.sales_total) * 100)})</span> : null}</dt>
                  <dd className="tabular">{formatMoney(report.gross_profit)}</dd>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <dt>− Gastos del negocio (sin compras de mercadería)</dt>
                  <dd className="tabular">{formatMoney(report.operating_expense_total)}</dd>
                </div>
                <div className={`flex justify-between border-t border-border pt-2 text-base font-semibold ${operating !== null && operating < 0 ? "text-destructive" : "text-success"}`}>
                  <dt>Resultado operativo estimado</dt>
                  <dd className="tabular">{formatMoney(operating)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">Estimado: depende de que los costos de los productos estén bien cargados. No incluye impuestos sobre la ganancia.</p>
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Egresos por categoría</CardTitle>
              <CardDescription>{range.label}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {expenseCats.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay egresos en el período.</p>
            ) : (
              <ul className="grid gap-3">
                {expenseCats.map(([id, v]) => (
                  <li key={id} className="grid gap-1">
                    <div className="flex justify-between text-sm">
                      <Link href={`/finance?period=${range.key}${range.key === "custom" ? `&from=${range.from}&to=${range.to}` : ""}&cat=${id}`} className="hover:underline">
                        {catName.get(id) ?? "—"}
                      </Link>
                      <span className="tabular">
                        {formatMoney(v.total)} <span className="text-xs text-muted-foreground">({formatPercent(expense > 0 ? (v.total / expense) * 100 : 0, 0)})</span>
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-warning" style={{ width: `${Math.max(2, expense > 0 ? (v.total / expense) * 100 : 0)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {incomeCats.length ? (
              <div className="mt-5 grid gap-1 border-t border-border pt-4 text-sm">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ingresos</p>
                {incomeCats.map(([id, v]) => (
                  <div key={id} className="flex justify-between">
                    <span>{catName.get(id) ?? "—"}</span>
                    <span className="tabular">{formatMoney(v.total)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card className="gap-0 py-0">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b border-border p-4">
          <p className="font-medium">Movimientos</p>
          <FilterForm action="/finance" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="period" value={range.key} />
            {range.key === "custom" ? (
              <>
                <input type="hidden" name="from" value={range.from} />
                <input type="hidden" name="to" value={range.to} />
              </>
            ) : null}
            <NativeSelect name="kind" defaultValue={kind} aria-label="Tipo" className="min-w-32">
              <option value="">Ingresos y egresos</option>
              <option value="income">Solo ingresos</option>
              <option value="expense">Solo egresos</option>
            </NativeSelect>
            <NativeSelect name="cat" defaultValue={cat} aria-label="Categoría" className="min-w-44">
              <option value="">Todas las categorías</option>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.kind === "income" ? "ingreso" : "egreso"})
                </option>
              ))}
            </NativeSelect>
          </FilterForm>
        </div>
        <CardContent className="px-0">
          {rows.length === 0 ? (
            <div className="p-4">
              <EmptyState icon={Landmark} title="No hay movimientos con esos filtros" description="Las ventas y los gastos de caja aparecen acá automáticamente." />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Fecha</TableHead>
                  <TableHead>Detalle</TableHead>
                  <TableHead className="hidden md:table-cell">Categoría</TableHead>
                  <TableHead className="hidden lg:table-cell">Origen</TableHead>
                  <TableHead className="text-right">Importe</TableHead>
                  {manage ? <TableHead className="w-12 pr-5" /> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => {
                  const amount = Number(m.amount);
                  const href = sourceHref(m);
                  const voidable = manage && !m.voided_at && !m.reverses_id && (m.source === "manual" || m.source === "cash");
                  return (
                    <TableRow key={m.id} className={m.voided_at ? "opacity-60" : ""}>
                      <TableCell className="pl-5 text-sm tabular">{formatDate(m.occurred_on)}</TableCell>
                      <TableCell className="text-sm">
                        {href ? (
                          <Link href={href} className="hover:underline">
                            {m.description ?? "—"}
                          </Link>
                        ) : (
                          (m.description ?? "—")
                        )}
                        {m.voided_at ? (
                          <Badge variant="destructive" className="ml-2">
                            Anulado
                          </Badge>
                        ) : null}
                        <span className="block text-xs text-muted-foreground">
                          {[m.payment_methods?.name, m.created_by ? people.get(m.created_by) : null, m.void_reason ? `Motivo: ${m.void_reason}` : null].filter(Boolean).join(" · ")}
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">{m.finance_categories?.name ?? "—"}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{FINANCE_SOURCE_LABELS[m.source] ?? m.source}</TableCell>
                      <TableCell className={`text-right font-medium tabular ${m.kind === "income" ? (amount >= 0 ? "text-success" : "text-destructive") : ""} ${m.voided_at ? "line-through" : ""}`}>
                        {m.kind === "income" ? formatMoney(amount, { sign: true }) : formatMoney(-amount, { sign: true })}
                      </TableCell>
                      {manage ? <TableCell className="pr-5 text-right">{voidable ? <VoidFinanceButton id={m.id} description={m.description ?? "Movimiento"} amount={amount} /> : null}</TableCell> : null}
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
              basePath="/finance"
              params={{ period: range.key, from: range.key === "custom" ? range.from : undefined, to: range.key === "custom" ? range.to : undefined, kind: kind || undefined, cat: cat || undefined }}
            />
          </div>
        ) : null}
      </Card>
    </div>
  );
}
