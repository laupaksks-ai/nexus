import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, History, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { StatCard } from "@/components/shared/stat-card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { addDays, relativeDay } from "@/lib/dates";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatPercent, formatQty } from "@/lib/format";
import { STOCK_MOVEMENT_LABELS } from "@/lib/labels";
import { pageParam } from "@/lib/search";
import { uuid } from "@/lib/validation/schemas";
import { AdjustStockDialog } from "@/modules/inventory/adjust-dialog";
import { DeleteProductButton, ToggleProductButton } from "@/modules/products/product-buttons";
import { ProductForm } from "@/modules/products/product-form";
import { getPeopleNames } from "@/server/people";
import { orgToday } from "@/server/reports";
import type { Product, StockMovement } from "@/types/domain";

export const metadata: Metadata = { title: "Producto" };

const PAGE = 25;
const REF_LINK: Record<string, (id: string) => string> = { sale: (id) => `/sales/${id}`, purchase: (id) => `/purchases/${id}` };

export default async function ProductPage({ params, searchParams }: PageProps<"/products/[id]">) {
  const ctx = await requireOrg("products:view");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const sp = await searchParams;
  const page = pageParam(sp.page);
  const today = orgToday(ctx);
  const viewCost = can(ctx, "products:view_cost");
  const manage = can(ctx, "products:manage");
  const canAdjust = can(ctx, "inventory:adjust");

  const { data: product } = await ctx.supabase
    .from("products")
    .select("*, categories(name), suppliers(id, name)")
    .eq("org_id", ctx.org.id)
    .eq("id", id)
    .maybeSingle();
  if (!product) notFound();
  const p = product as Product & { categories: { name: string } | null; suppliers: { id: string; name: string } | null };

  const since = addDays(today, -29);
  const [movRes, lotsRes, soldRes, catsRes, supsRes] = await Promise.all([
    ctx.supabase
      .from("stock_movements")
      .select("id, type, quantity, stock_after, unit_cost, reference_type, reference_id, reason, created_by, created_at", { count: "exact" })
      .eq("product_id", id)
      .order("created_at", { ascending: false })
      .range((page - 1) * PAGE, page * PAGE - 1),
    ctx.supabase
      .from("product_lots")
      .select("id, lot_code, expires_on, quantity_remaining, quantity_initial, unit_cost, created_at")
      .eq("product_id", id)
      .gt("quantity_remaining", 0)
      .order("expires_on", { ascending: true, nullsFirst: false }),
    ctx.supabase.from("stock_movements").select("quantity").eq("product_id", id).eq("type", "sale").gte("created_at", `${since}T00:00:00-03:00`),
    manage ? ctx.supabase.from("categories").select("id, name").eq("org_id", ctx.org.id).order("name") : Promise.resolve({ data: [] }),
    manage ? ctx.supabase.from("suppliers").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name") : Promise.resolve({ data: [] }),
  ]);
  const movements = (movRes.data ?? []) as StockMovement[];
  const lots = ((lotsRes.data ?? []) as { id: string; lot_code: string | null; expires_on: string | null; quantity_remaining: number; quantity_initial: number; unit_cost: number | null; created_at: string }[]).map(
    (l) => ({ ...l, quantity_remaining: Number(l.quantity_remaining) }),
  );
  const sold30 = ((soldRes.data ?? []) as { quantity: number }[]).reduce((s, m) => s - Number(m.quantity), 0);
  const people = await getPeopleNames(ctx, movements.map((m) => m.created_by));
  const stock = Number(p.stock);
  const minStock = Number(p.min_stock);
  const daysOfStock = sold30 > 0 ? Math.floor(stock / (sold30 / 30)) : null;

  return (
    <div className="grid gap-4">
      <Link href="/products" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Productos
      </Link>
      <PageHeader
        eyebrow={`${p.code}${p.barcode ? ` · ${p.barcode}` : ""}`}
        title={p.name}
        description={[p.categories?.name, p.brand, p.suppliers ? `Proveedor: ${p.suppliers.name}` : null].filter(Boolean).join(" · ") || undefined}
        actions={
          <>
            {!p.active ? <Badge variant="secondary">Dado de baja</Badge> : null}
            {canAdjust ? (
              <AdjustStockDialog product={{ id: p.id, name: p.name, unit: p.unit, stock, tracks_expiry: p.tracks_expiry }} lots={lots} viewCost={viewCost} />
            ) : null}
            {manage ? <ToggleProductButton id={p.id} active={p.active} /> : null}
            {manage && movRes.count === 0 ? <DeleteProductButton id={p.id} /> : null}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Stock"
          value={stock <= 0 ? "Sin stock" : formatQty(stock, p.unit)}
          hint={`Mínimo ${formatNumber(minStock)}`}
          tone={stock <= 0 ? "danger" : stock <= minStock ? "warning" : "default"}
        />
        <StatCard label="Precio de venta" value={formatMoney(p.sale_price)} hint={viewCost ? `Costo ${formatMoney(p.cost_price)}` : undefined} />
        {viewCost ? (
          <StatCard
            label="Margen"
            value={p.margin_pct === null ? "—" : formatPercent(Number(p.margin_pct))}
            hint={`Ganás ${formatMoney(Number(p.sale_price) - Number(p.cost_price))} por unidad`}
            tone={Number(p.margin_pct) > 0 ? "success" : "default"}
          />
        ) : null}
        <StatCard
          label="Vendido (30 días)"
          value={formatQty(sold30, p.unit)}
          hint={daysOfStock !== null ? `Alcanza para ~${daysOfStock} días` : "Sin ventas en 30 días"}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-5">
        <div className="grid content-start gap-4 xl:col-span-3">
          <Card>
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <History className="size-4" /> Historial de stock
                </CardTitle>
                <CardDescription>Cada cambio de stock, con quién y cuándo lo registró.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="px-0">
              {movements.length === 0 ? (
                <div className="px-5">
                  <EmptyState icon={History} title="Sin movimientos" description="Registrá un ingreso de mercadería para empezar a vender este producto." />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Fecha</TableHead>
                      <TableHead>Movimiento</TableHead>
                      <TableHead className="text-right">Cantidad</TableHead>
                      <TableHead className="text-right">Saldo</TableHead>
                      <TableHead className="hidden md:table-cell">Usuario</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {movements.map((m) => {
                      const meta = STOCK_MOVEMENT_LABELS[m.type];
                      const qty = Number(m.quantity);
                      const ref = m.reference_type && m.reference_id && REF_LINK[m.reference_type] ? REF_LINK[m.reference_type](m.reference_id) : null;
                      return (
                        <TableRow key={m.id}>
                          <TableCell className="pl-5 text-xs text-muted-foreground tabular">{formatDateTime(m.created_at)}</TableCell>
                          <TableCell className="max-w-64">
                            {ref ? (
                              <Link href={ref} className="hover:underline">
                                {meta.label}
                              </Link>
                            ) : (
                              meta.label
                            )}
                            {m.reason ? <span className="block truncate text-xs text-muted-foreground">{m.reason}</span> : null}
                          </TableCell>
                          <TableCell className={`text-right font-medium tabular ${qty > 0 ? "text-success" : ""}`}>
                            {qty > 0 ? "+" : ""}
                            {formatNumber(qty, 3)}
                          </TableCell>
                          <TableCell className="text-right tabular">{formatNumber(Number(m.stock_after), 3)}</TableCell>
                          <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{m.created_by ? people.get(m.created_by) ?? "—" : "Sistema"}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
            {movRes.count && movRes.count > PAGE ? (
              <div className="border-t border-border pt-3">
                <Pagination page={page} pageSize={PAGE} total={movRes.count} basePath={`/products/${p.id}`} params={{}} />
              </div>
            ) : null}
          </Card>

          {manage ? (
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Editar producto</CardTitle>
                  <CardDescription>El stock no se edita acá: usá “Mover stock” para que quede registrado.</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <ProductForm product={p} categories={catsRes.data ?? []} suppliers={supsRes.data ?? []} viewCost={viewCost} canStock={canAdjust} />
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="grid content-start gap-4 xl:col-span-2">
          <Card>
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Layers className="size-4" /> Lotes con stock
                </CardTitle>
                <CardDescription>Las ventas descuentan primero el lote que vence antes.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {lots.length === 0 ? (
                <p className="text-sm text-muted-foreground">{p.tracks_expiry ? "No hay lotes con stock." : "Este producto no controla vencimientos."}</p>
              ) : (
                <ul className="grid gap-2 text-sm">
                  {lots.map((l) => {
                    const days = l.expires_on ? Math.round((Date.parse(l.expires_on) - Date.parse(today)) / 86_400_000) : null;
                    return (
                      <li key={l.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{l.lot_code ?? "Sin código de lote"}</p>
                          <p className="text-xs text-muted-foreground">
                            Ingresó {formatDate(l.created_at)}
                            {viewCost && l.unit_cost !== null ? ` · costo ${formatMoney(l.unit_cost)}` : ""}
                          </p>
                        </div>
                        <span className="text-xs tabular">{formatQty(l.quantity_remaining, p.unit)}</span>
                        {l.expires_on ? (
                          <Badge variant={days! < 0 ? "destructive" : days! <= ctx.org.expiry_warning_days ? "warning" : "secondary"}>
                            {days! < 0 ? `Venció ${formatDate(l.expires_on)}` : `${formatDate(l.expires_on)} · ${relativeDay(l.expires_on, today).toLowerCase()}`}
                          </Badge>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          {p.description || p.image_url ? (
            <Card>
              <CardHeader>
                <CardTitle>Detalle</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {p.image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- URL externa cargada por el comercio
                  <img src={p.image_url} alt={p.name} className="max-h-56 w-full rounded-lg object-contain" loading="lazy" referrerPolicy="no-referrer" />
                ) : null}
                {p.description ? <p className="whitespace-pre-line text-muted-foreground">{p.description}</p> : null}
              </CardContent>
            </Card>
          ) : null}

          {!manage && !canAdjust ? null : (
            <Button asChild variant="outline">
              <Link href="/inventory">Ir a inventario</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
