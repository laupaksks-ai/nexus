import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { PrintButton } from "@/components/shared/print-button";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { homePath, requireOrg } from "@/lib/auth/session";
import { formatDateTime, formatMoney, formatTime } from "@/lib/format";
import { CASH_MOVEMENT_LABELS, PAYMENT_KIND_LABELS } from "@/lib/labels";
import { uuid } from "@/lib/validation/schemas";
import { getPeopleNames } from "@/server/people";
import type { CashMovementType, CashSession } from "@/types/domain";

export const metadata: Metadata = { title: "Turno de caja" };

export default async function CashSessionPage({ params }: PageProps<"/cash/[id]">) {
  const ctx = await requireOrg();
  if (!can(ctx, "cash:history") && !can(ctx, "cash:operate")) redirect(`${homePath(ctx)}?denied=1`);
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();

  const { data } = await ctx.supabase.from("cash_sessions").select("*, cash_registers(name)").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (!data) notFound();
  const s = data as CashSession & { cash_registers: { name: string } | null };
  // El historial de turnos cerrados es para quien tiene cash:history.
  if (s.status === "closed" && !can(ctx, "cash:history")) redirect("/cash");

  const [{ data: movs }, { data: expectedNow }] = await Promise.all([
    ctx.supabase.from("cash_movements").select("id, type, amount, description, created_by, created_at").eq("session_id", id).order("created_at"),
    s.status === "open" ? ctx.supabase.rpc("cash_expected", { p_session: id }) : Promise.resolve({ data: s.expected_cash }),
  ]);
  const movements = (movs ?? []) as { id: number; type: CashMovementType; amount: number; description: string | null; created_by: string | null; created_at: string }[];
  const people = await getPeopleNames(ctx, [s.opened_by, s.closed_by, ...movements.map((m) => m.created_by)]);
  const diff = s.difference === null ? null : Number(s.difference);
  const summary = s.summary;

  return (
    <div className="grid gap-4">
      <Link href="/cash" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ChevronLeft className="size-4" /> Caja
      </Link>
      <PageHeader
        eyebrow={s.cash_registers?.name ?? "Caja"}
        title={`Turno #${s.number}`}
        description={`Abierto ${formatDateTime(s.opened_at)} por ${s.opened_by ? people.get(s.opened_by) ?? "—" : "—"}${
          s.closed_at ? ` · cerrado ${formatDateTime(s.closed_at)} por ${s.closed_by ? people.get(s.closed_by) ?? "—" : "—"}` : ""
        }`}
        actions={
          <>
            <Badge variant={s.status === "open" ? "success" : "secondary"}>{s.status === "open" ? "Abierta" : "Cerrada"}</Badge>
            <PrintButton label="Imprimir" />
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Apertura" value={formatMoney(s.opening_amount)} />
        <StatCard label={s.status === "open" ? "Esperado ahora" : "Esperado"} value={formatMoney(Number(expectedNow ?? 0))} />
        <StatCard label="Contado" value={s.counted_cash === null ? "—" : formatMoney(s.counted_cash)} />
        <StatCard
          label="Diferencia"
          value={diff === null ? "—" : diff === 0 ? "Exacto" : formatMoney(diff, { sign: true })}
          tone={diff === null || diff === 0 ? "default" : diff > 0 ? "success" : "danger"}
        />
      </div>

      {s.closing_notes ? (
        <Card>
          <CardContent className="text-sm">
            <span className="font-medium">Observación del cierre:</span> {s.closing_notes}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        {summary ? (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Ventas del turno</CardTitle>
                <CardDescription>
                  {summary.sales_count} ventas por {formatMoney(summary.sales_total)}
                  {summary.cancelled_count ? ` · ${summary.cancelled_count} anuladas` : ""}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2 text-sm">
                {summary.payments.map((p) => (
                  <li key={p.method} className="flex justify-between gap-2">
                    <span>
                      {p.method} <span className="text-xs text-muted-foreground">· {PAYMENT_KIND_LABELS[p.kind]}</span>
                    </span>
                    <span className="tabular">{formatMoney(p.total)}</span>
                  </li>
                ))}
                {summary.payments.length === 0 ? <li className="text-muted-foreground">Sin ventas.</li> : null}
              </ul>
            </CardContent>
          </Card>
        ) : null}

        <Card className={summary ? "xl:col-span-2" : "xl:col-span-3"}>
          <CardHeader>
            <div>
              <CardTitle>Movimientos del cajón</CardTitle>
              <CardDescription>Todo lo que entró y salió en efectivo durante el turno.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border text-sm">
              {movements.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2">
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
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
