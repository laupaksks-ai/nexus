import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Plus, Receipt } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatMoney } from "@/lib/format";
import { periodParams, resolvePeriod } from "@/modules/finance/period";
import { PeriodFilter } from "@/modules/finance/period-filter";

export const metadata: Metadata = { title: "Compras" };
const PAGE_SIZE = 30;

export default async function PurchasesPage({ searchParams }: PageProps<"/inventory/purchases">) {
  const ctx = await requireTenant("inventory:read");
  const sp = await searchParams;
  const period = resolvePeriod(sp, ctx.tenant.timezone);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const canWrite = can(ctx.role, "inventory:write") && ctx.access === "full";

  // purchased_at es una fecha de calendario: se filtra con las fechas del período, sin horas.
  const { data: rows, count, error } = await ctx.supabase
    .from("purchases")
    .select("id, number, purchased_at, invoice_ref, total, status, suppliers(name), purchase_items(id)", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id)
    .gte("purchased_at", period.from)
    .lte("purchased_at", period.to)
    .order("purchased_at", { ascending: false })
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw error;

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/inventory">
          <ArrowLeft /> Inventario
        </Link>
      </Button>
      <PageHeader
        eyebrow="Inventario"
        title="Compras a proveedores"
        description="Cada compra ingresa stock con su costo. Si se anula, el stock vuelve atrás."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href="/inventory/purchases/new">
                <Plus /> Registrar compra
              </Link>
            </Button>
          ) : null
        }
      />
      <PeriodFilter basePath="/inventory/purchases" period={period} />

      {(rows ?? []).length === 0 ? (
        <EmptyState icon={Receipt} title="Sin compras en este período" description="Cuando llegue mercadería, registrala acá para que el stock y los costos queden al día." />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Compra</TableHead>
                <TableHead className="hidden md:table-cell">Proveedor</TableHead>
                <TableHead className="hidden sm:table-cell">Productos</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows!.map((p) => (
                <TableRow key={p.id} className={`relative ${p.status === "voided" ? "opacity-60" : ""}`}>
                  <TableCell>
                    <Link href={`/inventory/purchases/${p.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                      {p.number}
                    </Link>
                    {p.status === "voided" ? (
                      <Badge variant="outline" className="ml-2">
                        Anulada
                      </Badge>
                    ) : null}
                    <div className="text-xs text-muted-foreground">
                      {formatDate(p.purchased_at)}
                      {p.invoice_ref ? ` · ${p.invoice_ref}` : ""}
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">{p.suppliers?.name ?? <span className="text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="hidden tabular sm:table-cell">{p.purchase_items.length}</TableCell>
                  <TableCell className={`text-right font-medium tabular ${p.status === "voided" ? "line-through" : ""}`}>{formatMoney(p.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/inventory/purchases" params={periodParams(period)} />
          </div>
        </Card>
      )}
    </>
  );
}
