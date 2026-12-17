import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { History, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { homePath, requireOrg } from "@/lib/auth/session";
import { formatDateTime, formatMoney, formatTime } from "@/lib/format";
import { CASH_MOVEMENT_LABELS } from "@/lib/labels";
import { pageParam } from "@/lib/search";
import { CashMovementDialog, CloseCashDialog, OpenCashForm } from "@/modules/cash/cash-forms";
import { getPeopleNames } from "@/server/people";
import type { CashMovementType } from "@/types/domain";

export const metadata: Metadata = { title: "Caja" };

const PAGE = 20;

interface SessionRow {
  id: string;
  number: number;
  register_id: string;
  opened_at: string;
  opened_by: string | null;
  opening_amount: number;
  closed_at: string | null;
  closed_by: string | null;
  expected_cash: number | null;
  counted_cash: number | null;
  difference: number | null;
  cash_registers: { name: string } | null;
}

export default async function CashPage({ searchParams }: PageProps<"/cash">) {
  const ctx = await requireOrg();
  const operate = can(ctx, "cash:operate");
  const history = can(ctx, "cash:history");
  if (!operate && !history) redirect(`${homePath(ctx)}?denied=1`);
  const page = pageParam((await searchParams).page);

  const [{ data: registers }, { data: openRows }, closedRes, { data: categories }] = await Promise.all([
    ctx.supabase.from("cash_registers").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
    ctx.supabase
      .from("cash_sessions")
      .select("id, number, register_id, opened_at, opened_by, opening_amount, closed_at, closed_by, expected_cash, counted_cash, difference, cash_registers(name)")
      .eq("org_id", ctx.org.id)
      .eq("status", "open")
      .order("opened_at"),
    history || operate
      ? ctx.supabase
          .from("cash_sessions")
          .select("id, number, register_id, opened_at, opened_by, opening_amount, closed_at, closed_by, expected_cash, counted_cash, difference, cash_registers(name)", {
            count: "exact",
          })
          .eq("org_id", ctx.org.id)
          .eq("status", "closed")
          .order("closed_at", { ascending: false })
          .range(history ? (page - 1) * PAGE : 0, history ? page * PAGE - 1 : 0)
      : Promise.resolve({ data: [], count: 0 }),
    // Las ventas y las compras de mercadería se registran solas: no se eligen a mano.
    ctx.supabase.from("finance_categories").select("id, name, kind").eq("org_id", ctx.org.id).or("system_key.is.null,system_key.not.in.(sales,purchases,other_income,other_expense)").order("name"),
  ]);
  const open = (openRows ?? []) as unknown as SessionRow[];
  const closed = (closedRes.data ?? []) as unknown as SessionRow[];

  const details = await Promise.all(
    open.map(async (s) => {
      const [{ data: expected }, { data: movs }] = await Promise.all([
        ctx.supabase.rpc("cash_expected", { p_session: s.id }),
        ctx.supabase.from("cash_movements").select("id, type, amount, description, created_by, created_at").eq("session_id", s.id).order("created_at", { ascending: false }).limit(200),
      ]);
      return { session: s, expected: Number(expected ?? 0), movements: (movs ?? []) as { id: number; type: CashMovementType; amount: number; description: string | null; created_by: string | null; created_at: string }[] };
    }),
  );
  const people = await getPeopleNames(ctx, [
    ...open.map((s) => s.opened_by),
    ...closed.flatMap((s) => [s.opened_by, s.closed_by]),
    ...details.flatMap((d) => d.movements.map((m) => m.created_by)),
  ]);
  const freeRegisters = ((registers ?? []) as { id: string; name: string }[]).filter((r) => !open.some((s) => s.register_id === r.id));
  const lastCounted = closed[0]?.counted_cash ?? null;
  const tolerance = Number(ctx.org.cash_diff_tolerance ?? 0);
  const cats = (categories ?? []) as { id: string; name: string; kind: "income" | "expense" }[];

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Caja"
        description="Apertura, movimientos del cajón y arqueo al cierre. Las ventas en efectivo y los pagos a proveedores impactan solos."
      />

      {details.map(({ session: s, expected, movements }) => {
        const totals = new Map<CashMovementType, number>();
        for (const m of movements) totals.set(m.type, (totals.get(m.type) ?? 0) + Number(m.amount));
        return (
          <Card key={s.id} className="glow-primary">
            <CardHeader>
              <div className="flex w-full flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <span className="relative flex size-2.5">
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
                      <span className="relative inline-flex size-2.5 rounded-full bg-success" />
                    </span>
                    {s.cash_registers?.name ?? "Caja"} · turno #{s.number}
                  </CardTitle>
                  <CardDescription>
                    Abierta {formatDateTime(s.opened_at)} por {s.opened_by ? people.get(s.opened_by) ?? "—" : "—"} con {formatMoney(s.opening_amount)}
                  </CardDescription>
                </div>
                {operate ? (
                  <div className="flex flex-wrap gap-2">
                    <CashMovementDialog sessionId={s.id} type="expense" categories={cats} />
                    <CashMovementDialog sessionId={s.id} type="withdrawal" categories={cats} />
                    <CashMovementDialog sessionId={s.id} type="deposit" categories={cats} />
                    <CashMovementDialog sessionId={s.id} type="income" categories={cats} />
                    <CloseCashDialog sessionId={s.id} expected={expected} tolerance={tolerance} />
                  </div>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 lg:grid-cols-3">
              <div className="grid content-start gap-3">
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Efectivo esperado en el cajón</p>
                  <p className="mt-1 text-3xl font-semibold tabular">{formatMoney(expected)}</p>
                </div>
                <dl className="grid gap-1.5 text-sm">
                  {[...totals.entries()].map(([type, total]) => (
                    <div key={type} className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">{CASH_MOVEMENT_LABELS[type]}</dt>
                      <dd className={`tabular ${total < 0 ? "text-destructive" : ""}`}>{formatMoney(total, { sign: true })}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className="lg:col-span-2">
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Movimientos del turno</p>
                <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border text-sm scrollbar-thin">
                  {movements.map((m) => (
                    <li key={m.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="w-12 shrink-0 text-xs text-muted-foreground tabular">{formatTime(m.created_at)}</span>
                      <span className="min-w-0 flex-1 truncate">
                        {CASH_MOVEMENT_LABELS[m.type]}
                        {m.description ? <span className="text-muted-foreground"> · {m.description}</span> : null}
                      </span>
                      <span className="hidden text-xs text-muted-foreground sm:inline">{m.created_by ? people.get(m.created_by) : ""}</span>
                      <span className={`w-28 text-right font-medium tabular ${Number(m.amount) < 0 ? "text-destructive" : "text-success"}`}>
                        {formatMoney(Number(m.amount), { sign: true })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        );
      })}

      {operate && freeRegisters.length > 0 ? (
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <Wallet className="size-4" /> {open.length ? "Abrir otra caja" : "La caja está cerrada"}
              </CardTitle>
              <CardDescription>Para vender en el punto de venta tiene que haber una caja abierta.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <OpenCashForm registers={freeRegisters} suggested={lastCounted !== null ? Number(lastCounted) : null} />
          </CardContent>
        </Card>
      ) : null}

      {!operate && open.length === 0 ? (
        <EmptyState icon={Wallet} title="No hay cajas abiertas" description="Las aperturas y cierres los hace el personal con permiso de caja." />
      ) : null}

      {history ? (
        <Card className="gap-0 pb-0">
          <CardHeader className="pb-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <History className="size-4" /> Historial de cierres
              </CardTitle>
              <CardDescription>Cada turno con lo esperado, lo contado y la diferencia.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="px-0">
            {closed.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground">Todavía no hay cierres de caja.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Turno</TableHead>
                    <TableHead className="hidden md:table-cell">Apertura</TableHead>
                    <TableHead>Cierre</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Esperado</TableHead>
                    <TableHead className="hidden text-right sm:table-cell">Contado</TableHead>
                    <TableHead className="pr-5 text-right">Diferencia</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {closed.map((s) => {
                    const diff = Number(s.difference ?? 0);
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="pl-5">
                          <Link href={`/cash/${s.id}`} className="font-medium hover:underline">
                            #{s.number}
                          </Link>
                          <span className="block text-xs text-muted-foreground">{s.cash_registers?.name}</span>
                        </TableCell>
                        <TableCell className="hidden text-xs text-muted-foreground md:table-cell">
                          {formatDateTime(s.opened_at)}
                          <span className="block">{s.opened_by ? people.get(s.opened_by) : ""}</span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(s.closed_at)}
                          <span className="block">{s.closed_by ? people.get(s.closed_by) : ""}</span>
                        </TableCell>
                        <TableCell className="hidden text-right tabular sm:table-cell">{formatMoney(s.expected_cash)}</TableCell>
                        <TableCell className="hidden text-right tabular sm:table-cell">{formatMoney(s.counted_cash)}</TableCell>
                        <TableCell className="pr-5 text-right">
                          {diff === 0 ? (
                            <Badge variant="success">Exacto</Badge>
                          ) : (
                            <Badge variant={Math.abs(diff) > tolerance ? "destructive" : "warning"}>
                              {diff > 0 ? "+" : "−"}
                              {formatMoney(Math.abs(diff))}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
          {closedRes.count && closedRes.count > PAGE ? (
            <div className="border-t border-border py-3">
              <Pagination page={page} pageSize={PAGE} total={closedRes.count} basePath="/cash" params={{}} />
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
