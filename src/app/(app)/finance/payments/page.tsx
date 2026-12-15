import Link from "next/link";
import type { Metadata } from "next";
import { Download, HandCoins } from "lucide-react";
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
import { formatDateTime, formatMoney } from "@/lib/format";
import { periodParams, resolvePeriod } from "@/modules/finance/period";
import { PeriodFilter } from "@/modules/finance/period-filter";

export const metadata: Metadata = { title: "Cobros" };
const PAGE_SIZE = 30;

export default async function PaymentsPage({ searchParams }: PageProps<"/finance/payments">) {
  const ctx = await requireTenant(["payments:register", "finance:read"]);
  const sp = await searchParams;
  const tz = ctx.tenant.timezone;
  const period = resolvePeriod(sp, tz);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));

  const { data: methods } = await ctx.supabase.from("payment_methods").select("id, name").eq("tenant_id", ctx.tenant.id).order("sort_order");
  const method = typeof sp.method === "string" && (methods ?? []).some((m) => m.id === sp.method) ? sp.method : "";
  const showVoided = sp.voided === "1";

  let query = ctx.supabase
    .from("payments")
    .select("id, amount, paid_at, reference, notes, voided_at, void_reason, repair_order_id, sale_id, payment_methods(name), repair_orders(order_number), sales(number), customers(full_name)", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id)
    .gte("paid_at", period.fromIso)
    .lt("paid_at", period.toIso)
    .order("paid_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (method) query = query.eq("method_id", method);
  if (!showVoided) query = query.is("voided_at", null);

  const [{ data: rows, count, error }, { data: totals, error: e2 }] = await Promise.all([
    query,
    ctx.supabase.rpc("payments_totals", { p_tenant: ctx.tenant.id, p_from: period.fromIso, p_to: period.toIso }),
  ]);
  if (error) throw error;
  if (e2) throw e2;
  const total = (totals ?? []).reduce((acc, t) => acc + Number(t.amount ?? 0), 0);
  const keep = { method: method || undefined, voided: showVoided ? "1" : undefined };
  const exportHref = can(ctx.role, "reports:read") ? `/finance/export/payments?${new URLSearchParams(periodParams(period))}` : null;

  return (
    <>
      <PageHeader
        eyebrow="Finanzas"
        title="Cobros"
        description="Todo el dinero que entró: pagos de reparaciones y ventas, por medio de pago."
        actions={
          exportHref ? (
            <Button asChild variant="outline">
              <a href={exportHref}>
                <Download /> Exportar CSV
              </a>
            </Button>
          ) : null
        }
      />
      <PeriodFilter basePath="/finance/payments" period={period} keep={keep} />

      <dl className="mb-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-5">
        <StatTile label="Total cobrado" value={formatMoney(total)} highlight />
        {(totals ?? [])
          .filter((t) => Number(t.amount) > 0)
          .map((t) => (
            <StatTile key={t.method_id} label={`${t.method_name} · ${t.payments}`} value={formatMoney(t.amount)} />
          ))}
      </dl>

      <FilterForm action="/finance/payments" className="mb-4 flex flex-wrap items-center gap-3">
        {Object.entries(periodParams(period)).map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <NativeSelect name="method" defaultValue={method} aria-label="Medio de pago" className="w-56">
          <option value="">Todos los medios</option>
          {(methods ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <input type="checkbox" name="voided" value="1" defaultChecked={showVoided} className="accent-primary" /> Mostrar anulados
        </label>
      </FilterForm>

      {(rows ?? []).length === 0 ? (
        <EmptyState icon={HandCoins} title="Sin cobros en este período" description="Los pagos se registran desde cada reparación o al hacer una venta." />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Concepto</TableHead>
                <TableHead className="hidden md:table-cell">Medio</TableHead>
                <TableHead className="text-right">Importe</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows!.map((p) => {
                const href = p.repair_order_id ? `/repairs/${p.repair_order_id}` : p.sale_id ? `/finance/sales/${p.sale_id}` : null;
                const label = p.repair_orders?.order_number ? `Orden ${p.repair_orders.order_number}` : p.sales?.number ? `Venta ${p.sales.number}` : "Cobro";
                return (
                  <TableRow key={p.id} className={p.voided_at ? "opacity-60" : ""}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(p.paid_at, tz)}</TableCell>
                    <TableCell>
                      {href ? (
                        <Link href={href} className="font-medium hover:text-brand">
                          {label}
                        </Link>
                      ) : (
                        label
                      )}
                      <div className="text-xs text-muted-foreground">
                        {[p.customers?.full_name, p.reference].filter(Boolean).join(" · ") || "Sin cliente"}
                        <span className="md:hidden"> · {p.payment_methods?.name}</span>
                      </div>
                      {p.voided_at ? <div className="text-xs text-destructive">Anulado: {p.void_reason}</div> : null}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{p.payment_methods?.name}</TableCell>
                    <TableCell className={`text-right font-medium tabular ${p.voided_at ? "line-through" : ""}`}>
                      {formatMoney(p.amount)}
                      {p.voided_at ? (
                        <div>
                          <Badge variant="outline">Anulado</Badge>
                        </div>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/finance/payments" params={{ ...periodParams(period), ...keep }} />
          </div>
        </Card>
      )}
    </>
  );
}
