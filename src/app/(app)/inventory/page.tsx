import { searchTerm } from "@/lib/utils";
import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Boxes, Plus, Receipt, Search, Settings2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatMoney, formatNumber } from "@/lib/format";
import { uuid } from "@/lib/validation/schemas";

export const metadata: Metadata = { title: "Inventario" };

const PAGE_SIZE = 30;

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const ctx = await requireTenant("inventory:read");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const category = typeof sp.category === "string" && uuid.safeParse(sp.category).success ? sp.category : "";
  const view = sp.view === "low" || sp.view === "inactive" ? sp.view : "";
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const showCosts = can(ctx.role, "finance:read") || can(ctx.role, "inventory:write");

  let query = ctx.supabase
    .from("products")
    .select("id, name, sku, stock, min_stock, sale_price, avg_cost, low_stock, is_active, location, compatible_brand, compatible_model, categories(name)", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id)
    .eq("is_active", view !== "inactive")
    .order("name")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  const term = searchTerm(q);
  if (term) query = query.like("search", `%${term}%`);
  if (category) query = query.eq("category_id", category);
  if (view === "low") query = query.eq("low_stock", true);

  const [{ data, count, error }, { data: categories }, { count: lowCount }] = await Promise.all([
    query,
    ctx.supabase.from("categories").select("id, name").eq("tenant_id", ctx.tenant.id).order("sort_order").order("name"),
    ctx.supabase.from("products").select("id", { count: "exact", head: true }).eq("tenant_id", ctx.tenant.id).eq("is_active", true).eq("low_stock", true),
  ]);
  if (error) throw error;
  const rows = data ?? [];
  const canWrite = can(ctx.role, "inventory:write") && ctx.access === "full";
  const filtered = Boolean(q || category || view);

  return (
    <>
      <PageHeader
        eyebrow="Stock"
        title="Inventario"
        description="Repuestos y productos con stock transaccional: cada entrada y salida queda registrada."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/inventory/purchases">
                <Receipt /> Compras
              </Link>
            </Button>
            {can(ctx.role, "inventory:write") ? (
              <Button asChild variant="outline">
                <Link href="/inventory/settings">
                  <Settings2 /> Categorías y proveedores
                </Link>
              </Button>
            ) : null}
            {canWrite ? (
              <Button asChild>
                <Link href="/inventory/new">
                  <Plus /> Nuevo producto
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {lowCount ? (
        <Link
          href="/inventory?view=low"
          className="mb-4 flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-4 py-2.5 text-sm text-warning hover:bg-warning/15"
        >
          <AlertTriangle className="size-4" /> {lowCount} producto{lowCount === 1 ? "" : "s"} en o por debajo del stock mínimo
        </Link>
      ) : null}

      <FilterForm action="/inventory" className="mb-4 grid gap-2 sm:grid-cols-[1fr_200px_180px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Nombre, SKU o modelo compatible" className="pl-9" aria-label="Buscar productos" />
        </div>
        <NativeSelect name="category" defaultValue={category} aria-label="Categoría">
          <option value="">Todas las categorías</option>
          {(categories ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="view" defaultValue={view} aria-label="Vista">
          <option value="">Activos</option>
          <option value="low">Stock bajo</option>
          <option value="inactive">Inactivos</option>
        </NativeSelect>
        <Button type="submit" variant="outline">
          Buscar
        </Button>
      </FilterForm>

      {rows.length === 0 ? (
        <EmptyState
          icon={Boxes}
          title={filtered ? "No hay productos con esos filtros" : "Todavía no cargaste productos"}
          description={filtered ? "Probá con otra búsqueda." : "Cargá repuestos con su stock y costo para descontarlos automáticamente en cada reparación."}
          action={
            canWrite && !filtered ? (
              <Button asChild>
                <Link href="/inventory/new">
                  <Plus /> Nuevo producto
                </Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Producto</TableHead>
                <TableHead className="hidden md:table-cell">Categoría</TableHead>
                <TableHead className="text-right">Stock</TableHead>
                {showCosts ? <TableHead className="hidden text-right lg:table-cell">Costo prom.</TableHead> : null}
                <TableHead className="hidden text-right sm:table-cell">Precio</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.id} className="relative">
                  <TableCell>
                    <Link href={`/inventory/${p.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                      {p.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {[p.sku, [p.compatible_brand, p.compatible_model].filter(Boolean).join(" "), p.location].filter(Boolean).join(" · ")}
                    </div>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{p.categories?.name ?? "—"}</TableCell>
                  <TableCell className="text-right tabular">
                    {p.low_stock ? (
                      <Badge variant={p.stock === 0 ? "destructive" : "warning"}>{formatNumber(p.stock)}</Badge>
                    ) : (
                      formatNumber(p.stock)
                    )}
                  </TableCell>
                  {showCosts ? <TableCell className="hidden text-right tabular text-muted-foreground lg:table-cell">{formatMoney(p.avg_cost)}</TableCell> : null}
                  <TableCell className="hidden text-right tabular sm:table-cell">{formatMoney(p.sale_price)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/inventory" params={{ q, category, view }} />
          </div>
        </Card>
      )}
    </>
  );
}
