import type { Metadata } from "next";
import Link from "next/link";
import { Download, Package, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatMoney, formatPercent, formatQty } from "@/lib/format";
import { firstParam, ilikeAny, pageParam } from "@/lib/search";
import { ImportProductsDialog } from "@/modules/products/import-dialog";
import { getInventoryOverview } from "@/server/reports";
import type { Category, Product } from "@/types/domain";

export const metadata: Metadata = { title: "Productos" };

const PAGE = 30;

type Row = Pick<Product, "id" | "code" | "barcode" | "name" | "brand" | "unit" | "cost_price" | "sale_price" | "margin_pct" | "stock" | "min_stock" | "active"> & {
  categories: { name: string; color: string | null } | null;
};

export default async function ProductsPage({ searchParams }: PageProps<"/products">) {
  const ctx = await requireOrg("products:view");
  const sp = await searchParams;
  const q = firstParam(sp.q)?.trim() ?? "";
  const category = firstParam(sp.category) ?? "";
  const status = firstParam(sp.status) ?? "active";
  const page = pageParam(sp.page);
  const viewCost = can(ctx, "products:view_cost");
  const manage = can(ctx, "products:manage");

  let query = ctx.supabase
    .from("products")
    .select("id, code, barcode, name, brand, unit, cost_price, sale_price, margin_pct, stock, min_stock, active, categories(name, color)", { count: "exact" })
    .eq("org_id", ctx.org.id);
  const or = q ? ilikeAny(q, ["name", "code", "barcode", "brand"]) : null;
  if (or) query = query.or(or);
  if (category === "none") query = query.is("category_id", null);
  else if (category) query = query.eq("category_id", category);
  if (status === "active") query = query.eq("active", true);
  else if (status === "inactive") query = query.eq("active", false);
  else if (status === "out") query = query.eq("active", true).lte("stock", 0);
  else if (status === "low") {
    const inv = await getInventoryOverview(ctx, 500);
    query = query.in("id", inv.low_stock.length ? inv.low_stock.map((p) => p.id) : ["00000000-0000-0000-0000-000000000000"]);
  }

  const [{ data, count }, { data: cats }] = await Promise.all([
    query.order("name").range((page - 1) * PAGE, page * PAGE - 1),
    ctx.supabase.from("categories").select("id, name, color").eq("org_id", ctx.org.id).order("name"),
  ]);
  const rows = (data ?? []) as unknown as Row[];
  const categories = (cats ?? []) as Category[];
  const filtered = Boolean(q || category || status !== "active");

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Productos"
        description="Catálogo con precios, márgenes y stock. El stock cambia solo con ventas, compras y ajustes de inventario."
        actions={
          <>
            <Button asChild variant="outline">
              <a href="/products/export" download>
                <Download /> Exportar CSV
              </a>
            </Button>
            {manage ? <ImportProductsDialog /> : null}
            {manage ? (
              <Button asChild>
                <Link href="/products/new">
                  <Plus /> Nuevo producto
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <Card className="gap-0 py-0">
        <FilterForm action="/products" className="flex flex-wrap items-end gap-2 border-b border-border p-4">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input name="q" defaultValue={q} placeholder="Buscar por nombre, código, código de barras o marca" className="pl-9" aria-label="Buscar productos" />
          </div>
          <NativeSelect name="category" defaultValue={category} aria-label="Categoría" className="min-w-40">
            <option value="">Todas las categorías</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="none">Sin categoría</option>
          </NativeSelect>
          <NativeSelect name="status" defaultValue={status} aria-label="Estado" className="min-w-36">
            <option value="active">Activos</option>
            <option value="low">Stock bajo</option>
            <option value="out">Sin stock</option>
            <option value="inactive">Dados de baja</option>
            <option value="all">Todos</option>
          </NativeSelect>
          <Button type="submit" variant="secondary">
            Buscar
          </Button>
        </FilterForm>

        <CardContent className="px-0">
          {rows.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Package}
                title={filtered ? "No hay productos con esos filtros" : "Todavía no cargaste productos"}
                description={filtered ? "Probá con otra búsqueda o quitá los filtros." : "Cargalos uno por uno o importá tu lista desde una planilla CSV."}
                action={
                  !filtered && manage ? (
                    <Button asChild size="sm">
                      <Link href="/products/new">
                        <Plus /> Nuevo producto
                      </Link>
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Producto</TableHead>
                  <TableHead className="hidden md:table-cell">Categoría</TableHead>
                  <TableHead className="text-right">Stock</TableHead>
                  {viewCost ? <TableHead className="hidden text-right lg:table-cell">Costo</TableHead> : null}
                  <TableHead className="text-right">Precio</TableHead>
                  {viewCost ? <TableHead className="hidden text-right sm:table-cell">Margen</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => {
                  const stock = Number(p.stock);
                  const low = stock > 0 && stock <= Number(p.min_stock);
                  return (
                    <TableRow key={p.id} className={p.active ? "" : "opacity-60"}>
                      <TableCell className="max-w-72">
                        <Link href={`/products/${p.id}`} className="block truncate font-medium hover:underline">
                          {p.name}
                        </Link>
                        <span className="block truncate text-xs text-muted-foreground">
                          {p.code}
                          {p.barcode ? ` · ${p.barcode}` : ""}
                          {p.brand ? ` · ${p.brand}` : ""}
                          {!p.active ? " · dado de baja" : ""}
                        </span>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        {p.categories ? (
                          <span className="inline-flex items-center gap-1.5 text-sm">
                            <span className="size-2 rounded-full" style={{ background: p.categories.color ?? "var(--muted-foreground)" }} />
                            {p.categories.name}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge variant={stock <= 0 ? "destructive" : low ? "warning" : "secondary"} className="tabular">
                          {stock <= 0 ? "Sin stock" : formatQty(stock, p.unit)}
                        </Badge>
                      </TableCell>
                      {viewCost ? <TableCell className="hidden text-right tabular text-muted-foreground lg:table-cell">{formatMoney(p.cost_price)}</TableCell> : null}
                      <TableCell className="text-right font-medium tabular">{formatMoney(p.sale_price)}</TableCell>
                      {viewCost ? (
                        <TableCell className={`hidden text-right tabular sm:table-cell ${Number(p.margin_pct) > 0 ? "text-success" : "text-muted-foreground"}`}>
                          {p.margin_pct === null ? "—" : formatPercent(Number(p.margin_pct))}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
        {count ? (
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE} total={count} basePath="/products" params={{ q, category, status }} />
          </div>
        ) : null}
      </Card>
    </div>
  );
}
