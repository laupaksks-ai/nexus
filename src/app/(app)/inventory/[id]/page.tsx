import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime, formatMoney, formatNumber } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";
import { AdjustStockDialog } from "@/modules/inventory/adjust-dialog";
import { ProductForm } from "@/modules/inventory/product-form";
import { MOVEMENT_LABELS } from "@/modules/inventory/schema";
import { getTeam } from "@/modules/tenants/queries";

export const metadata: Metadata = { title: "Producto" };

export default async function ProductPage({ params }: PageProps<"/inventory/[id]">) {
  const ctx = await requireTenant("inventory:read");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const { data: p } = await ctx.supabase.from("products").select("*, categories(name), suppliers(name)").eq("id", id).eq("tenant_id", ctx.tenant.id).maybeSingle();
  if (!p) notFound();

  const canWrite = can(ctx.role, "inventory:write") && ctx.access === "full";
  const showCosts = can(ctx.role, "finance:read") || can(ctx.role, "inventory:write");
  const [{ data: movements }, team, cats, sups, uses] = await Promise.all([
    ctx.supabase
      .from("stock_movements")
      .select("id, kind, quantity, unit_cost, balance_after, reference_type, reference_id, note, created_by, created_at")
      .eq("product_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    getTeam(ctx),
    canWrite ? ctx.supabase.from("categories").select("id, name").eq("tenant_id", ctx.tenant.id).order("sort_order").order("name") : Promise.resolve({ data: [] }),
    canWrite ? ctx.supabase.from("suppliers").select("id, name").eq("tenant_id", ctx.tenant.id).is("archived_at", null).order("name") : Promise.resolve({ data: [] }),
    can(ctx.role, "repairs:read")
      ? ctx.supabase.from("repair_parts").select("id, repair_order_id, repair_orders(order_number)").eq("product_id", id).limit(200)
      : Promise.resolve({ data: [] }),
  ]);
  const names = new Map(team.map((m) => [m.id, m.name]));
  const orderByPart = new Map((uses.data ?? []).map((u) => [u.id, { id: u.repair_order_id, number: u.repair_orders?.order_number }]));

  return (
    <>
      <PageHeader
        eyebrow="Inventario"
        title={p.name}
        description={[p.sku, p.categories?.name, p.suppliers?.name ? `Proveedor: ${p.suppliers.name}` : null].filter(Boolean).join(" · ") || undefined}
        actions={can(ctx.role, "inventory:adjust") && ctx.access === "full" ? <AdjustStockDialog productId={p.id} stock={p.stock} /> : null}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Card className="gap-1 px-5 py-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Stock</p>
          <p className="text-2xl font-semibold tabular">
            {formatNumber(p.stock)} {p.low_stock ? <Badge variant="warning">bajo mínimo</Badge> : null}
          </p>
          <p className="text-xs text-muted-foreground">Mínimo {formatNumber(p.min_stock)}</p>
        </Card>
        <Card className="gap-1 px-5 py-4">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Precio de venta</p>
          <p className="text-2xl font-semibold tabular">{formatMoney(p.sale_price)}</p>
        </Card>
        {showCosts ? (
          <>
            <Card className="gap-1 px-5 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Costo promedio</p>
              <p className="text-2xl font-semibold tabular">{formatMoney(p.avg_cost)}</p>
              <p className="text-xs text-muted-foreground">Última compra {formatMoney(p.purchase_price)}</p>
            </Card>
            <Card className="gap-1 px-5 py-4">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Valor en stock</p>
              <p className="text-2xl font-semibold tabular">{formatMoney(p.stock * p.avg_cost)}</p>
            </Card>
          </>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Movimientos</CardTitle>
            <CardDescription>Inmutables: las correcciones se hacen con un nuevo ajuste.</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            {(movements ?? []).length === 0 ? (
              <p className="px-6 text-sm text-muted-foreground">Sin movimientos.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Movimiento</TableHead>
                    <TableHead className="text-right">Cantidad</TableHead>
                    <TableHead className="text-right">Saldo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movements!.map((m) => {
                    const order = m.reference_type === "repair_part" && m.reference_id ? orderByPart.get(m.reference_id) : null;
                    return (
                      <TableRow key={m.id}>
                        <TableCell>
                          <div className="font-medium">{MOVEMENT_LABELS[m.kind] ?? m.kind}</div>
                          <div className="text-xs text-muted-foreground">
                            {formatDateTime(m.created_at, ctx.tenant.timezone)}
                            {m.created_by ? ` · ${names.get(m.created_by) ?? "ex empleado"}` : ""}
                            {showCosts ? ` · costo ${formatMoney(m.unit_cost)}` : ""}
                          </div>
                          {order?.id ? (
                            <Link href={`/repairs/${order.id}`} className="text-xs text-brand hover:underline">
                              Orden {order.number}
                            </Link>
                          ) : m.note ? (
                            <div className="text-xs text-muted-foreground">{m.note}</div>
                          ) : null}
                        </TableCell>
                        <TableCell className={`text-right tabular ${m.quantity < 0 ? "text-destructive" : "text-success"}`}>
                          {m.quantity > 0 ? "+" : ""}
                          {formatNumber(m.quantity)}
                        </TableCell>
                        <TableCell className="text-right tabular">{formatNumber(m.balance_after)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        {canWrite ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Datos del producto</CardTitle>
              <CardDescription>El stock y el costo solo cambian con movimientos.</CardDescription>
            </CardHeader>
            <CardContent>
              <ProductForm product={p} categories={cats.data ?? []} suppliers={sups.data ?? []} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
