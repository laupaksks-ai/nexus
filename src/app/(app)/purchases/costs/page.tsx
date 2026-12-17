import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, Scale, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { homePath, requireOrg } from "@/lib/auth/session";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { firstParam } from "@/lib/search";
import { normalizeText } from "@/modules/sales/cart";

export const metadata: Metadata = { title: "Comparar costos" };

interface Row {
  product_id: string;
  supplier_id: string;
  last_cost: number | null;
  last_purchase_at: string | null;
  products: { name: string; cost_price: number; sale_price: number; active: boolean } | null;
  suppliers: { name: string } | null;
}

export default async function CostsPage({ searchParams }: PageProps<"/purchases/costs">) {
  const ctx = await requireOrg();
  if (!can(ctx, "purchases:manage") && !(can(ctx, "finance:view") && can(ctx, "products:view_cost"))) redirect(`${homePath(ctx)}?denied=1`);
  const sp = await searchParams;
  const q = (firstParam(sp.q) ?? "").slice(0, 60);
  const only = firstParam(sp.only) ?? "multi";

  const { data } = await ctx.supabase
    .from("product_suppliers")
    .select("product_id, supplier_id, last_cost, last_purchase_at, products(name, cost_price, sale_price, active), suppliers(name)")
    .eq("org_id", ctx.org.id)
    .not("last_cost", "is", null)
    .limit(50000);

  const byProduct = new Map<string, { name: string; cost: number; price: number; offers: { supplier: string; supplierId: string; cost: number; at: string | null }[] }>();
  for (const r of (data ?? []) as unknown as Row[]) {
    if (!r.products?.active) continue;
    const entry = byProduct.get(r.product_id) ?? { name: r.products.name, cost: Number(r.products.cost_price), price: Number(r.products.sale_price), offers: [] };
    entry.offers.push({ supplier: r.suppliers?.name ?? "—", supplierId: r.supplier_id, cost: Number(r.last_cost), at: r.last_purchase_at });
    byProduct.set(r.product_id, entry);
  }
  const words = normalizeText(q).split(/\s+/).filter(Boolean);
  const list = [...byProduct.entries()]
    .map(([id, p]) => ({ id, ...p, offers: p.offers.sort((a, b) => a.cost - b.cost) }))
    .filter((p) => (only === "multi" ? p.offers.length > 1 : true))
    .filter((p) => words.every((w) => normalizeText(p.name).includes(w)))
    .map((p) => {
      const best = p.offers[0];
      const worst = p.offers[p.offers.length - 1];
      const saving = p.offers.length > 1 && worst.cost > 0 ? ((worst.cost - best.cost) / worst.cost) * 100 : 0;
      return { ...p, best, saving };
    })
    .sort((a, b) => b.saving - a.saving || a.name.localeCompare(b.name, "es"))
    .slice(0, 300);

  return (
    <div className="grid gap-4">
      <Link href="/purchases" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> Compras
      </Link>
      <PageHeader
        title="Comparar costos entre proveedores"
        description="Último costo que te cobró cada proveedor por el mismo producto, según tus compras registradas. Arriba, los productos donde más podés ahorrar."
      />
      <Card className="gap-0 py-0">
        <div className="border-b border-border p-4">
          <FilterForm action="/purchases/costs" className="flex flex-wrap items-end gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={q} placeholder="Buscar producto" aria-label="Buscar producto" className="w-56 pl-9" />
            </div>
            <NativeSelect name="only" defaultValue={only} aria-label="Productos" className="min-w-52">
              <option value="multi">Con 2 o más proveedores</option>
              <option value="all">Todos los comprados</option>
            </NativeSelect>
          </FilterForm>
        </div>
        <CardContent className="px-0">
          {list.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={Scale}
                title="Todavía no hay costos para comparar"
                description="La comparación se arma sola a medida que registrás compras del mismo producto a distintos proveedores."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Producto</TableHead>
                  <TableHead>Costos por proveedor (más barato primero)</TableHead>
                  <TableHead className="text-right">Costo actual</TableHead>
                  <TableHead className="pr-5 text-right">Ahorro posible</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="pl-5 align-top">
                      <Link href={`/products/${p.id}`} className="font-medium hover:underline">
                        {p.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">Precio de venta {formatMoney(p.price)}</span>
                    </TableCell>
                    <TableCell className="align-top">
                      <ul className="grid gap-1 text-sm">
                        {p.offers.map((o, i) => (
                          <li key={o.supplierId} className="flex flex-wrap items-center gap-2">
                            <span className={i === 0 && p.offers.length > 1 ? "font-medium text-success" : ""}>{o.supplier}</span>
                            <span className="tabular">{formatMoney(o.cost)}</span>
                            {o.at ? <span className="text-xs text-muted-foreground">({formatDate(o.at)})</span> : null}
                            {i === 0 && p.offers.length > 1 ? <Badge variant="success">Más barato</Badge> : null}
                          </li>
                        ))}
                      </ul>
                    </TableCell>
                    <TableCell className="text-right align-top tabular">{formatMoney(p.cost)}</TableCell>
                    <TableCell className="pr-5 text-right align-top tabular">{p.saving > 0 ? <span className="font-medium text-success">{formatPercent(p.saving)}</span> : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">Los costos son los de la última compra registrada a cada proveedor; no se consultan listas de precios externas.</p>
    </div>
  );
}
