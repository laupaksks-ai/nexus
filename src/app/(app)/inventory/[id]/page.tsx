import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { addDays } from "@/lib/analytics/dates";
import { listMargin, productPerformance } from "@/lib/analytics/products";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime, formatMoney, formatNumber, formatPercent, MOVEMENT_LABELS } from "@/lib/format";
import { listCategories } from "@/modules/finance/queries";
import { DeleteProductButton } from "@/modules/inventory/delete-product-button";
import { MovementDialog } from "@/modules/inventory/movement-dialog";
import { ProductFormDialog } from "@/modules/inventory/product-form-dialog";
import { loadDataset } from "@/server/dataset";
import type { InventoryMovement, Product } from "@/types/domain";

export const metadata: Metadata = { title: "Producto" };

const INBOUND = new Set(["initial", "purchase", "sale_void", "adjustment_in", "return"]);

export default async function ProductPage({ params }: PageProps<"/inventory/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await requireOrg();
  const [{ data: raw }, { data: moves }, categories, ds] = await Promise.all([
    ctx.supabase.from("products").select("*").eq("id", id).eq("org_id", ctx.org.id).maybeSingle(),
    ctx.supabase.from("inventory_movements").select("*").eq("org_id", ctx.org.id).eq("product_id", id).order("created_at", { ascending: false }).limit(200),
    listCategories(ctx),
    loadDataset(ctx),
  ]);
  if (!raw) notFound();
  const p = { ...raw, unit_cost: Number(raw.unit_cost), sale_price: Number(raw.sale_price), stock: Number(raw.stock), min_stock: Number(raw.min_stock) } as Product;
  const money = (n: number) => formatMoney(n, ctx.org.currency);
  const range = { from: addDays(ds.today, -89), to: ds.today };
  const perf = productPerformance(ds.saleItems, ds.sales, ds.products, range, 90).find((x) => x.productId === p.id);
  const movements = (moves ?? []) as InventoryMovement[];
  const canManage = can(ctx.role, "products:manage");

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-3 -ml-2">
        <Link href="/inventory">
          <ArrowLeft /> Inventario
        </Link>
      </Button>
      <PageHeader
        title={p.name}
        description={[p.sku, p.description].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {p.active ? (
              <MovementDialog
                defaultProductId={p.id}
                products={[{ id: p.id, name: p.name, stock: p.stock, unit_cost: p.unit_cost, unit: p.unit }]}
                trigger={
                  <Button variant="outline">
                    <ArrowLeftRight /> Movimiento
                  </Button>
                }
              />
            ) : (
              <Badge variant="secondary">Inactivo</Badge>
            )}
            {canManage ? (
              <>
                <ProductFormDialog
                  product={p}
                  categories={categories}
                  trigger={
                    <Button variant="outline">
                      <Pencil /> Editar
                    </Button>
                  }
                />
                <DeleteProductButton id={p.id} name={p.name} />
              </>
            ) : null}
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard accent label="Stock actual" value={`${formatNumber(p.stock)} ${p.unit}`} hint={`Mínimo ${formatNumber(p.min_stock)}`} />
        <StatCard label="Margen de lista" value={formatPercent(listMargin(p))} hint={`Costo ${money(p.unit_cost)} · Precio ${money(p.sale_price)}`} />
        <StatCard label="Vendido (90 días)" value={perf ? `${formatNumber(perf.units)} ${p.unit}` : "0"} hint={perf ? `Ingresos ${money(perf.revenue)}` : "Sin ventas recientes"} />
        <StatCard
          label="Cobertura de stock"
          value={perf?.daysOfStock != null ? `${formatNumber(perf.daysOfStock, 0)} días` : "—"}
          hint={perf ? `Margen real ${formatPercent(perf.marginPct)}` : "Se calcula con las ventas de 90 días"}
        />
      </section>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Historial de movimientos</CardTitle>
        </CardHeader>
        {movements.length === 0 ? (
          <CardContent>
            <p className="text-sm text-muted-foreground">Sin movimientos registrados.</p>
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Fecha</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="text-right">Cantidad</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Costo unit.</TableHead>
                <TableHead className="hidden pr-5 md:table-cell">Motivo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movements.map((m) => {
                const inbound = INBOUND.has(m.type);
                return (
                  <TableRow key={m.id}>
                    <TableCell className="pl-5 text-muted-foreground">{formatDateTime(m.created_at)}</TableCell>
                    <TableCell>
                      <Badge variant={inbound ? "success" : "secondary"}>{MOVEMENT_LABELS[m.type]}</Badge>
                    </TableCell>
                    <TableCell className={`text-right font-medium tabular ${inbound ? "text-success" : ""}`}>
                      {inbound ? "+" : "−"}
                      {formatNumber(Number(m.quantity))}
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground tabular sm:table-cell">{m.unit_cost != null ? money(Number(m.unit_cost)) : "—"}</TableCell>
                    <TableCell className="hidden max-w-72 truncate pr-5 text-muted-foreground md:table-cell">
                      {m.sale_id ? (
                        <Link href={`/sales?sale=${m.sale_id}`} className="hover:text-primary">
                          {m.reason ?? "Venta"}
                        </Link>
                      ) : (
                        (m.reason ?? "—")
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}
