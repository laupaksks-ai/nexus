import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarClock, History, PackageCheck, PackageX, Plus, Snail } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { PeriodFilter } from "@/components/shared/period-filter";
import { StatCard } from "@/components/shared/stat-card";
import { TabNav } from "@/components/motion/tab-nav";
import { can } from "@/lib/auth/permissions";
import { requireOrg, type OrgContext } from "@/lib/auth/session";
import { resolveRange } from "@/lib/dates";
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQty } from "@/lib/format";
import { STOCK_MOVEMENT_LABELS } from "@/lib/labels";
import { firstParam, pageParam } from "@/lib/search";
import { AdjustStockDialog } from "@/modules/inventory/adjust-dialog";
import { getPeopleNames } from "@/server/people";
import { getInventoryOverview, orgToday } from "@/server/reports";
import type { ProductUnit, StockMovementType } from "@/types/domain";

export const metadata: Metadata = { title: "Inventario" };

const TABS = ["low", "expiry", "idle", "movements"] as const;
type Tab = (typeof TABS)[number];
const PAGE = 50;

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const ctx = await requireOrg("products:view");
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(firstParam(sp.tab) ?? "") ? (firstParam(sp.tab) as Tab) : "low";
  const canAdjust = can(ctx, "inventory:adjust");
  const viewCost = can(ctx, "products:view_cost");
  const inv = await getInventoryOverview(ctx, 200);
  const today = orgToday(ctx);

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Inventario"
        description="Estado del stock, vencimientos y el historial completo de movimientos. Para ingresar mercadería, contar o registrar pérdidas, usá “Mover stock” en cada producto."
        actions={
          can(ctx, "products:manage") ? (
            <Button asChild variant="outline">
              <Link href="/products/new">
                <Plus /> Nuevo producto
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Productos activos" value={formatNumber(inv.active_products, 0)} hint={`${formatNumber(inv.stock_units)} unidades en stock`} icon={PackageCheck} href="/products" />
        <StatCard
          label="Stock bajo / sin stock"
          value={`${inv.low_stock_count} / ${inv.out_of_stock_count}`}
          tone={inv.out_of_stock_count ? "danger" : inv.low_stock_count ? "warning" : "default"}
          icon={PackageX}
          href="/inventory?tab=low"
        />
        <StatCard label="Stock a precio de venta" value={formatMoney(inv.stock_value_sale, { compact: true })} hint="Lo que facturarías vendiendo todo" />
        {viewCost && inv.stock_value_cost !== null ? (
          <StatCard
            label="Stock a costo"
            value={formatMoney(inv.stock_value_cost, { compact: true })}
            hint={`Ganancia potencial ${formatMoney(inv.stock_value_sale - inv.stock_value_cost, { compact: true })}`}
          />
        ) : (
          <StatCard label="Lotes por vencer" value={formatNumber(inv.expiring.length, 0)} icon={CalendarClock} href="/inventory?tab=expiry" />
        )}
      </div>

      <Suspense>
        <TabNav
          label="Secciones de inventario"
          active={tab}
          items={[
            { key: "low", href: "/inventory?tab=low", label: "Stock bajo", count: inv.low_stock.length },
            { key: "expiry", href: "/inventory?tab=expiry", label: "Vencimientos", count: inv.expiring.length },
            { key: "idle", href: "/inventory?tab=idle", label: "Sin movimiento", count: inv.no_movement.length },
            { key: "movements", href: "/inventory?tab=movements", label: "Movimientos" },
          ]}
        />
      </Suspense>

      {tab === "low" ? (
        <Card className="py-0">
          <CardContent className="px-0">
            {inv.low_stock.length === 0 ? (
              <div className="p-4">
                <EmptyState icon={PackageCheck} title="Ningún producto bajo el mínimo" description="Definí el stock mínimo de cada producto para recibir alertas de reposición." />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Producto</TableHead>
                    <TableHead className="hidden sm:table-cell">Proveedor</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead className="text-right">Mínimo</TableHead>
                    {canAdjust ? <TableHead className="pr-5 text-right">Acción</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inv.low_stock.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="pl-5">
                        <Link href={`/products/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{p.code}</span>
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">{p.supplier ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        <Badge variant={p.stock <= 0 ? "destructive" : "warning"}>{p.stock <= 0 ? "Sin stock" : formatQty(p.stock, p.unit)}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular text-muted-foreground">{formatNumber(p.min_stock)}</TableCell>
                      {canAdjust ? (
                        <TableCell className="pr-5 text-right">
                          <AdjustStockDialog
                            product={{ id: p.id, name: p.name, unit: p.unit, stock: p.stock, tracks_expiry: p.tracks_expiry }}
                            viewCost={viewCost}
                            trigger={
                              <Button size="sm" variant="outline">
                                Ingresar
                              </Button>
                            }
                          />
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "expiry" ? (
        <Card className="py-0">
          <CardContent className="px-0">
            {inv.expiring.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  icon={CalendarClock}
                  title="Sin vencimientos próximos"
                  description={`No hay lotes vencidos ni que venzan en los próximos ${inv.expiry_warning_days} días.`}
                />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Producto</TableHead>
                    <TableHead>Lote</TableHead>
                    <TableHead className="text-right">Cantidad</TableHead>
                    <TableHead className="text-right">Vence</TableHead>
                    {canAdjust ? <TableHead className="pr-5 text-right">Acción</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inv.expiring.map((l) => (
                    <TableRow key={l.lot_id}>
                      <TableCell className="pl-5">
                        <Link href={`/products/${l.id}`} className="font-medium hover:underline">
                          {l.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{l.lot_code ?? "—"}</TableCell>
                      <TableCell className="text-right tabular">{formatQty(l.quantity, l.unit)}</TableCell>
                      <TableCell className="text-right">
                        <Badge variant={l.days_left < 0 ? "destructive" : l.days_left <= 3 ? "warning" : "secondary"}>
                          {formatDate(l.expires_on)} · {l.days_left < 0 ? "vencido" : l.days_left === 0 ? "hoy" : `${l.days_left} d`}
                        </Badge>
                      </TableCell>
                      {canAdjust ? (
                        <TableCell className="pr-5 text-right">
                          <AdjustStockDialog
                            product={{ id: l.id, name: l.name, unit: l.unit, stock: l.quantity, tracks_expiry: true }}
                            lots={[{ id: l.lot_id, lot_code: l.lot_code, expires_on: l.expires_on, quantity_remaining: l.quantity }]}
                            viewCost={viewCost}
                            defaultType="expired"
                            trigger={
                              <Button size="sm" variant="outline">
                                Dar de baja
                              </Button>
                            }
                          />
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === "idle" ? (
        <Card className="py-0">
          <CardContent className="px-0">
            {inv.no_movement.length === 0 ? (
              <div className="p-4">
                <EmptyState icon={Snail} title="Todo rota" description={`Todos los productos con stock tuvieron ventas en los últimos ${inv.no_movement_days} días.`} />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-5">Producto</TableHead>
                    <TableHead className="text-right">Stock</TableHead>
                    <TableHead className="pr-5 text-right">Última venta</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inv.no_movement.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="pl-5">
                        <Link href={`/products/${p.id}`} className="font-medium hover:underline">
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular">{formatQty(p.stock, p.unit)}</TableCell>
                      <TableCell className="pr-5 text-right text-sm text-muted-foreground">{p.last_sale ? formatDate(p.last_sale) : "Nunca se vendió"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
          <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
            Productos con stock y sin ventas en los últimos {inv.no_movement_days} días (configurable en Configuración). Hoy es {formatDate(today)}.
          </p>
        </Card>
      ) : null}

      {tab === "movements" ? <Movements ctx={ctx} sp={sp} today={today} /> : null}
    </div>
  );
}

async function Movements({ ctx, sp, today }: { ctx: OrgContext; sp: Record<string, string | string[] | undefined>; today: string }) {
  const range = resolveRange({ period: firstParam(sp.period) ?? "7d", from: firstParam(sp.from), to: firstParam(sp.to) }, today);
  const type = firstParam(sp.type) ?? "";
  const page = pageParam(sp.page);

  let query = ctx.supabase
    .from("stock_movements")
    .select("id, type, quantity, stock_after, reason, reference_type, reference_id, created_by, created_at, products(id, name, unit)", { count: "exact" })
    .eq("org_id", ctx.org.id)
    .gte("created_at", `${range.from}T00:00:00-03:00`)
    .lt("created_at", `${range.to}T23:59:59.999-03:00`);
  if (type && type in STOCK_MOVEMENT_LABELS) query = query.eq("type", type);
  const { data, count } = await query.order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const rows = (data ?? []) as unknown as {
    id: number;
    type: StockMovementType;
    quantity: number;
    stock_after: number;
    reason: string | null;
    reference_type: string | null;
    reference_id: string | null;
    created_by: string | null;
    created_at: string;
    products: { id: string; name: string; unit: ProductUnit } | null;
  }[];
  const people = await getPeopleNames(ctx, rows.map((r) => r.created_by));

  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-end gap-2 border-b border-border p-4">
        <PeriodFilter basePath="/inventory" range={range} extra={{ tab: "movements", type: type || undefined }} />
        <FilterForm action="/inventory" className="flex items-end gap-2">
          <input type="hidden" name="tab" value="movements" />
          <input type="hidden" name="period" value={range.key} />
          {range.key === "custom" ? (
            <>
              <input type="hidden" name="from" value={range.from} />
              <input type="hidden" name="to" value={range.to} />
            </>
          ) : null}
          <div className="grid gap-1">
            <label htmlFor="mtype" className="text-xs text-muted-foreground">
              Tipo
            </label>
            <NativeSelect id="mtype" name="type" defaultValue={type} className="min-w-44">
              <option value="">Todos</option>
              {Object.entries(STOCK_MOVEMENT_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        </FilterForm>
      </div>
      <CardContent className="px-0">
        {rows.length === 0 ? (
          <div className="p-4">
            <EmptyState icon={History} title="Sin movimientos en el período" description="Probá con otro período o tipo de movimiento." />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Fecha</TableHead>
                <TableHead>Producto</TableHead>
                <TableHead>Movimiento</TableHead>
                <TableHead className="text-right">Cantidad</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Saldo</TableHead>
                <TableHead className="hidden pr-5 lg:table-cell">Usuario</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((m) => {
                const qty = Number(m.quantity);
                return (
                  <TableRow key={m.id}>
                    <TableCell className="pl-5 text-xs text-muted-foreground tabular">{formatDateTime(m.created_at)}</TableCell>
                    <TableCell className="max-w-56">
                      {m.products ? (
                        <Link href={`/products/${m.products.id}`} className="block truncate hover:underline">
                          {m.products.name}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="max-w-56">
                      {m.reference_type === "sale" && m.reference_id ? (
                        <Link href={`/sales/${m.reference_id}`} className="hover:underline">
                          {STOCK_MOVEMENT_LABELS[m.type].label}
                        </Link>
                      ) : (
                        STOCK_MOVEMENT_LABELS[m.type].label
                      )}
                      {m.reason ? <span className="block truncate text-xs text-muted-foreground">{m.reason}</span> : null}
                    </TableCell>
                    <TableCell className={`text-right font-medium tabular ${qty > 0 ? "text-success" : ""}`}>
                      {qty > 0 ? "+" : ""}
                      {formatNumber(qty, 3)}
                    </TableCell>
                    <TableCell className="hidden text-right tabular sm:table-cell">{formatNumber(Number(m.stock_after), 3)}</TableCell>
                    <TableCell className="hidden pr-5 text-xs text-muted-foreground lg:table-cell">{m.created_by ? people.get(m.created_by) ?? "—" : "Sistema"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {count ? (
        <div className="border-t border-border py-3">
          <Pagination
            page={page}
            pageSize={PAGE}
            total={count}
            basePath="/inventory"
            params={{ tab: "movements", period: range.key, from: range.key === "custom" ? range.from : undefined, to: range.key === "custom" ? range.to : undefined, type: type || undefined }}
          />
        </div>
      ) : null}
    </Card>
  );
}
