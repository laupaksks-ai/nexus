import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StatTile } from "@/components/shared/stat-tile";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime, formatMoney } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { CashMovements, cashTotals } from "@/modules/finance/cash-movements";
import { getPeopleNames } from "@/modules/tenants/queries";

export const metadata: Metadata = { title: "Cierre de caja" };

export default async function CashRegisterPage({ params }: PageProps<"/finance/cash/[id]">) {
  const ctx = await requireTenant(["cash:operate", "finance:read"]);
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const tz = ctx.tenant.timezone;
  const { data: r } = await ctx.supabase.from("cash_registers").select("*").eq("id", id).eq("tenant_id", ctx.tenant.id).maybeSingle();
  if (!r) notFound();
  const { data: movements, error } = await ctx.supabase.rpc("cash_register_movements", { p_register: id });
  if (error) throw error;
  const totals = cashTotals(movements ?? []);
  const names = await getPeopleNames(ctx, [r.opened_by, r.closed_by]);
  const diff = Number(r.difference ?? 0);

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/finance/cash">
          <ArrowLeft /> Caja
        </Link>
      </Button>
      <PageHeader
        eyebrow="Caja"
        title={r.closed_at ? `Cierre del ${formatDateTime(r.closed_at, tz)}` : "Caja abierta"}
        description={`Abierta el ${formatDateTime(r.opened_at, tz)} por ${names.get(r.opened_by ?? "") ?? "—"}${r.closed_at ? ` · cerrada por ${names.get(r.closed_by ?? "") ?? "—"}` : ""}.`}
      />
      <dl className="mb-6 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label="Apertura" value={formatMoney(r.opening_amount)} />
        <StatTile label="Cobros en efectivo" value={formatMoney(totals.income)} />
        <StatTile label="Gastos en efectivo" value={formatMoney(totals.expense)} />
        <StatTile label="Esperado" value={r.closed_at ? formatMoney(r.expected_amount) : "—"} />
        <StatTile label="Contado" value={r.closed_at ? formatMoney(r.counted_amount) : "—"} />
        <StatTile
          label="Diferencia"
          value={r.closed_at ? `${diff > 0 ? "+" : ""}${formatMoney(diff)}` : "—"}
          valueClassName={r.closed_at ? (diff === 0 ? "text-success" : diff < 0 ? "text-destructive" : "text-warning") : ""}
        />
      </dl>
      {r.notes ? <p className="mb-6 rounded-lg border border-border px-4 py-3 text-sm">{r.notes}</p> : null}
      <Card>
        <CardHeader>
          <CardTitle>Movimientos en efectivo</CardTitle>
        </CardHeader>
        <CardContent>
          <CashMovements rows={movements ?? []} timeZone={tz} />
        </CardContent>
      </Card>
    </>
  );
}

