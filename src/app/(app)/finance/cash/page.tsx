import Link from "next/link";
import type { Metadata } from "next";
import { Vault } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatTile } from "@/components/shared/stat-tile";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime, formatMoney } from "@/lib/format";
import { CashMovements, cashTotals } from "@/modules/finance/cash-movements";
import { CloseCashDialog, OpenCashForm } from "@/modules/finance/cash-forms";
import { getPeopleNames } from "@/modules/tenants/queries";

export const metadata: Metadata = { title: "Caja" };
const PAGE_SIZE = 15;

export default async function CashPage({ searchParams }: PageProps<"/finance/cash">) {
  const ctx = await requireTenant(["cash:operate", "finance:read"]);
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const tz = ctx.tenant.timezone;
  const canOperate = can(ctx.role, "cash:operate") && ctx.access === "full";

  const [{ data: current, error: e1 }, { data: history, count, error: e2 }] = await Promise.all([
    ctx.supabase.from("cash_registers").select("*").eq("tenant_id", ctx.tenant.id).is("closed_at", null).maybeSingle(),
    ctx.supabase
      .from("cash_registers")
      .select("*", { count: "exact" })
      .eq("tenant_id", ctx.tenant.id)
      .not("closed_at", "is", null)
      .order("closed_at", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;

  const [expectedRes, movementsRes] = current
    ? await Promise.all([ctx.supabase.rpc("cash_register_expected", { p_register: current.id }), ctx.supabase.rpc("cash_register_movements", { p_register: current.id })])
    : [null, null];
  if (expectedRes?.error) throw expectedRes.error;
  if (movementsRes?.error) throw movementsRes.error;
  const movements = movementsRes?.data ?? [];
  const totals = cashTotals(movements);
  const expected = Number(expectedRes?.data ?? 0);
  const names = await getPeopleNames(ctx, [current?.opened_by, ...(history ?? []).flatMap((r) => [r.opened_by, r.closed_by])]);

  return (
    <>
      <PageHeader eyebrow="Finanzas" title="Caja" description="Efectivo del mostrador: apertura, cobros y gastos en efectivo, y cierre con arqueo." />

      {current ? (
        <Card className="mb-6">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                Caja abierta <Badge variant="success">Abierta</Badge>
              </CardTitle>
              <CardDescription>
                Desde {formatDateTime(current.opened_at, tz)} · {names.get(current.opened_by ?? "") ?? "—"}
              </CardDescription>
            </div>
            {canOperate ? <CloseCashDialog registerId={current.id} expected={expected} /> : null}
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <StatTile label="Apertura" value={formatMoney(current.opening_amount)} />
              <StatTile label="Cobros en efectivo" value={formatMoney(totals.income)} />
              <StatTile label="Gastos en efectivo" value={formatMoney(totals.expense)} />
              <StatTile label="Efectivo esperado" value={formatMoney(expected)} highlight />
            </dl>
            <CashMovements rows={movements} timeZone={tz} />
          </CardContent>
        </Card>
      ) : (
        <Card className="mb-6">
          <CardHeader>
            <div>
              <CardTitle>No hay caja abierta</CardTitle>
              <CardDescription>
                Abrí la caja para que los cobros y gastos en efectivo queden registrados en ella. Sin caja abierta, los pagos en efectivo se guardan igual, pero no entran en ningún arqueo.
              </CardDescription>
            </div>
          </CardHeader>
          {canOperate ? (
            <CardContent>
              <OpenCashForm />
            </CardContent>
          ) : null}
        </Card>
      )}

      <h2 className="mb-3 text-sm font-medium uppercase tracking-wide text-muted-foreground">Cierres anteriores</h2>
      {(history ?? []).length === 0 ? (
        <EmptyState icon={Vault} title="Sin cierres todavía" description="Cada vez que cierres la caja, el arqueo queda acá." />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cierre</TableHead>
                <TableHead className="hidden md:table-cell">Responsable</TableHead>
                <TableHead className="text-right">Esperado</TableHead>
                <TableHead className="text-right">Contado</TableHead>
                <TableHead className="text-right">Diferencia</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history!.map((r) => {
                const diff = Number(r.difference ?? 0);
                return (
                  <TableRow key={r.id} className="relative">
                    <TableCell>
                      <Link href={`/finance/cash/${r.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                        {formatDateTime(r.closed_at, tz)}
                      </Link>
                      <div className="text-xs text-muted-foreground">Abierta {formatDateTime(r.opened_at, tz)}</div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{names.get(r.closed_by ?? "") ?? "—"}</TableCell>
                    <TableCell className="text-right tabular">{formatMoney(r.expected_amount)}</TableCell>
                    <TableCell className="text-right tabular">{formatMoney(r.counted_amount)}</TableCell>
                    <TableCell className={`text-right font-medium tabular ${diff === 0 ? "text-success" : diff < 0 ? "text-destructive" : "text-warning"}`}>
                      {diff > 0 ? "+" : ""}
                      {formatMoney(diff)}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/finance/cash" params={{}} />
          </div>
        </Card>
      )}
    </>
  );
}

