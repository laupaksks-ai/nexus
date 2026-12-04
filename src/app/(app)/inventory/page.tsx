import Link from "next/link";
import type { Metadata } from "next";
import { AlertTriangle, ArrowLeftRight, Download, Package, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { listMargin, stockAlerts } from "@/lib/analytics/products";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatMoney, formatNumber, formatPercent } from "@/lib/format";
import { listCategories } from "@/modules/finance/queries";
import { CategoriesDialog } from "@/modules/finance/categories-dialog";
import { MovementDialog } from "@/modules/inventory/movement-dialog";
import { ProductFormDialog } from "@/modules/inventory/product-form-dialog";
import type { Product } from "@/types/domain";

export const metadata: Metadata = { title: "Inventario" };

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const filter = sp.filter === "low" ? "low" : sp.filter === "inactive" ? "inactive" : "all";

  const [{ data, error }, categories] = await Promise.all([
    ctx.supabase.from("products").select("*").eq("org_id", ctx.org.id).order("name").limit(2000),
    listCategories(ctx),
  ]);
  if (error) throw error;
  const products = (data ?? []).map((p) => ({
    ...p,
    unit_cost: Number(p.unit_cost),
    sale_price: Number(p.sale_price),
    stock: Number(p.stock),
    min_stock: Number(p.min_stock),
  })) as Product[];
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const alerts = stockAlerts(products);
  const lowIds = new Set(alerts.map((a) => a.productId));
  const money = (n: number) => formatMoney(n, ctx.org.currency);
  const canManage = can(ctx.role, "products:manage");

  let rows = products;
  if (filter === "low") rows = rows.filter((p) => lowIds.has(p.id));
  else if (filter === "inactive") rows = rows.filter((p) => !p.active);
  else rows = rows.filter((p) => p.active);
  if (q) {
    const needle = q.toLowerCase();
    rows = rows.filter((p) => p.name.toLowerCase().includes(needle) || p.sku?.toLowerCase().includes(needle));
  }

  const active = products.filter((p) => p.active);
  const stockValue = active.reduce((a, p) => a + p.stock * p.unit_cost, 0);
  const retailValue = active.reduce((a, p) => a + p.stock * p.sale_price, 0);
  const movementProducts = active.map((p) => ({ id: p.id, name: p.name, stock: p.stock, unit_cost: p.unit_cost, unit: p.unit }));

  const newButton = canManage ? (
    <ProductFormDialog
      autoOpenParam
      categories={categories}
      trigger={
        <Button>
          <Plus /> Nuevo producto
        </Button>
      }
    />
  ) : null;

  return (
    <>
      <PageHeader
        title="Inventario"
        description="Productos, existencias y márgenes. El stock se actualiza con cada venta y movimiento."
        actions={
          <>
            {can(ctx.role, "categories:manage") ? <CategoriesDialog categories={categories} defaultKind="product" /> : null}
            <Button asChild variant="outline">
              <a href="/api/reports/inventory" download>
                <Download /> Exportar
              </a>
            </Button>
            <MovementDialog
              products={movementProducts}
              trigger={
                <Button variant="outline">
                  <ArrowLeftRight /> Movimiento
                </Button>
              }
            />
            {newButton}
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Productos activos" value={formatNumber(active.length)} icon={Package} />
        <StatCard label="Valor del stock (costo)" value={money(stockValue)} accent />
        <StatCard label="Valor a precio de venta" value={money(retailValue)} hint={stockValue > 0 ? `Margen potencial ${money(retailValue - stockValue)}` : undefined} />
        <StatCard label="Alertas de stock" value={formatNumber(alerts.length)} icon={AlertTriangle} hint={alerts.filter((a) => a.severity === "out").length + " agotados"} />
      </section>

      <Card className="mt-4">
        <CardHeader>
          <form className="flex w-full flex-col gap-2 sm:flex-row" action="/inventory">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={q} placeholder="Buscar por nombre o SKU…" className="pl-9" aria-label="Buscar productos" />
            </div>
            <NativeSelect name="filter" defaultValue={filter} className="sm:w-48" aria-label="Filtro">
              <option value="all">Activos</option>
              <option value="low">Stock bajo / agotado</option>
              <option value="inactive">Inactivos</option>
            </NativeSelect>
            <Button type="submit" variant="secondary">
              Aplicar
            </Button>
          </form>
        </CardHeader>
        {rows.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={Package}
              title={products.length === 0 ? "Todavía no hay productos" : "Sin resultados"}
              description={products.length === 0 ? "Cargá productos con su costo y precio para controlar stock y márgenes." : "Probá con otro filtro."}
              action={products.length === 0 ? newButton : undefined}
            />
          </CardContent>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Producto</TableHead>
                <TableHead className="hidden md:table-cell">Categoría</TableHead>
                <TableHead className="text-right">Stock</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Costo</TableHead>
                <TableHead className="text-right">Precio</TableHead>
                <TableHead className="pr-5 text-right">Margen</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => {
                const m = listMargin(p);
                const alert = alerts.find((a) => a.productId === p.id);
                return (
                  <TableRow key={p.id}>
                    <TableCell className="pl-5">
                      <Link href={`/inventory/${p.id}`} className="font-medium hover:text-primary">
                        {p.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{p.sku ?? "Sin SKU"}</span>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{p.category_id ? catName.get(p.category_id) : "—"}</TableCell>
                    <TableCell className="text-right tabular">
                      <span className="inline-flex items-center gap-2">
                        {alert ? <Badge variant={alert.severity === "out" ? "destructive" : "warning"}>{alert.severity === "out" ? "Agotado" : "Bajo"}</Badge> : null}
                        {formatNumber(p.stock)} <span className="text-xs text-muted-foreground">{p.unit}</span>
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground tabular sm:table-cell">{money(p.unit_cost)}</TableCell>
                    <TableCell className="text-right tabular">{money(p.sale_price)}</TableCell>
                    <TableCell className={`pr-5 text-right font-medium tabular ${m !== null && m < 0.2 ? "text-warning" : ""} ${m !== null && m < 0 ? "!text-destructive" : ""}`}>
                      {formatPercent(m)}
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
