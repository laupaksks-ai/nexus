import type { Metadata } from "next";
import Link from "next/link";
import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { firstParam } from "@/lib/search";
import { uuid } from "@/lib/validation/schemas";
import { PurchaseForm, type PurchaseProduct } from "@/modules/purchases/purchase-form";
import { orgToday } from "@/server/reports";
import type { PaymentKind, ProductUnit } from "@/types/domain";

export const metadata: Metadata = { title: "Nueva compra" };

export default async function NewPurchasePage({ searchParams }: PageProps<"/purchases/new">) {
  const ctx = await requireOrg("purchases:manage");
  const sp = await searchParams;
  const supplierParam = firstParam(sp.supplier);

  const [{ data: suppliers }, { data: methods }, { data: sessions }, { data: lastCosts }] = await Promise.all([
    ctx.supabase.from("suppliers").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
    ctx.supabase.from("payment_methods").select("id, name, kind").eq("org_id", ctx.org.id).eq("active", true).order("sort_order"),
    ctx.supabase.from("cash_sessions").select("id, number, cash_registers(name)").eq("org_id", ctx.org.id).eq("status", "open").order("opened_at"),
    ctx.supabase.from("product_suppliers").select("product_id, supplier_id, last_cost").eq("org_id", ctx.org.id).limit(50000),
  ]);

  const products: PurchaseProduct[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await ctx.supabase
      .from("products")
      .select("id, code, barcode, name, brand, unit, cost_price, tracks_expiry, supplier_id")
      .eq("org_id", ctx.org.id)
      .eq("active", true)
      .order("name")
      .range(from, from + 999);
    const rows = (data ?? []) as { id: string; code: string; barcode: string | null; name: string; brand: string | null; unit: ProductUnit; cost_price: number; tracks_expiry: boolean; supplier_id: string | null }[];
    for (const p of rows) products.push({ id: p.id, code: p.code, barcode: p.barcode, name: p.name, brand: p.brand, unit: p.unit, cost: Number(p.cost_price), tracksExpiry: p.tracks_expiry, supplierId: p.supplier_id });
    if (rows.length < 1000) break;
  }

  const costs: Record<string, number> = {};
  for (const r of (lastCosts ?? []) as { product_id: string; supplier_id: string; last_cost: number | null }[]) {
    if (r.last_cost !== null) costs[`${r.supplier_id}:${r.product_id}`] = Number(r.last_cost);
  }
  const supplierList = (suppliers ?? []) as { id: string; name: string }[];
  const defaultSupplier = supplierParam && uuid.safeParse(supplierParam).success && supplierList.some((s) => s.id === supplierParam) ? supplierParam : null;
  const open = (sessions ?? []) as unknown as { id: string; number: number; cash_registers: { name: string } | null }[];

  return (
    <div className="grid gap-4">
      <PageHeader eyebrow="Compras" title="Nueva compra" description="Cargá lo que te entregó el proveedor: suma el stock, actualiza costos y registra lo que pagaste y lo que quedó a deber." />
      {supplierList.length === 0 ? (
        <EmptyState
          icon={Truck}
          title="Primero cargá un proveedor"
          description="Las compras se registran a nombre de un proveedor."
          action={
            can(ctx, "suppliers:manage") ? (
              <Button asChild>
                <Link href="/suppliers">Ir a Proveedores</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <PurchaseForm
          suppliers={supplierList}
          products={products}
          lastCosts={costs}
          methods={((methods ?? []) as { id: string; name: string; kind: PaymentKind }[]).map((m) => ({ id: m.id, name: m.name, kind: m.kind }))}
          sessions={open.map((s) => ({ id: s.id, label: `${s.cash_registers?.name ?? "Caja"} · turno #${s.number}` }))}
          defaultSupplier={defaultSupplier}
          today={orgToday(ctx)}
        />
      )}
    </div>
  );
}
