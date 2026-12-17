import type { Metadata } from "next";
import Link from "next/link";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { OpenCashForm } from "@/modules/cash/cash-forms";
import type { PosCustomer, PosProduct } from "@/modules/sales/pos";
import { PointOfSaleClient } from "@/modules/sales/pos-loader";
import type { PaymentMethod } from "@/types/domain";

export const metadata: Metadata = { title: "Punto de venta" };

const MAX_PRODUCTS = 10_000;

export default async function PosPage() {
  const ctx = await requireOrg("pos:sell");
  const canCredit = can(ctx, "credit:sell");

  const { data: sessions } = await ctx.supabase.from("cash_sessions").select("id, number, cash_registers(name)").eq("org_id", ctx.org.id).eq("status", "open").order("opened_at");
  const open = (sessions ?? []) as unknown as { id: string; number: number; cash_registers: { name: string } | null }[];

  if (open.length === 0) {
    const { data: registers } = await ctx.supabase.from("cash_registers").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name");
    return (
      <div className="mx-auto grid w-full max-w-2xl gap-4 pt-6">
        {can(ctx, "cash:operate") ? (
          <Card>
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Wallet className="size-4" /> Abrí la caja para empezar a vender
                </CardTitle>
                <CardDescription>Cada venta queda asociada al turno de caja abierto, para que el arqueo cierre al final del día.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <OpenCashForm registers={(registers ?? []) as { id: string; name: string }[]} suggested={null} />
            </CardContent>
          </Card>
        ) : (
          <EmptyState
            icon={Wallet}
            title="La caja está cerrada"
            description="Pedile a un encargado que abra la caja para poder registrar ventas."
            action={
              <Button asChild variant="outline" size="sm">
                <Link href="/sales">Ver ventas</Link>
              </Button>
            }
          />
        )}
      </div>
    );
  }

  // Catálogo activo completo en memoria: búsqueda y lectura de códigos instantáneas.
  const products: PosProduct[] = [];
  for (let from = 0; from < MAX_PRODUCTS; from += 1000) {
    const { data } = await ctx.supabase
      .from("products")
      .select("id, code, barcode, name, brand, unit, sale_price, stock, categories(name)")
      .eq("org_id", ctx.org.id)
      .eq("active", true)
      .order("name")
      .range(from, from + 999);
    const rows = (data ?? []) as unknown as {
      id: string;
      code: string;
      barcode: string | null;
      name: string;
      brand: string | null;
      unit: PosProduct["unit"];
      sale_price: number;
      stock: number;
      categories: { name: string } | null;
    }[];
    for (const p of rows) {
      products.push({ id: p.id, code: p.code, barcode: p.barcode, name: p.name, brand: p.brand, unit: p.unit, price: Number(p.sale_price), stock: Number(p.stock), category: p.categories?.name ?? null });
    }
    if (rows.length < 1000) break;
  }

  const [{ data: methods }, { data: customers }] = await Promise.all([
    ctx.supabase.from("payment_methods").select("id, name, kind, active, sort_order").eq("org_id", ctx.org.id).eq("active", true).order("sort_order"),
    canCredit
      ? ctx.supabase.from("customers").select("id, name, balance, credit_limit, document").eq("org_id", ctx.org.id).eq("active", true).order("name").limit(2000)
      : Promise.resolve({ data: [] }),
  ]);
  const payMethods = ((methods ?? []) as PaymentMethod[]).filter((m) => m.kind !== "account" || canCredit);

  return (
    <PointOfSaleClient
      orgId={ctx.org.id}
      products={products}
      methods={payMethods.map((m) => ({ id: m.id, name: m.name, kind: m.kind }))}
      customers={((customers ?? []) as { id: string; name: string; balance: number; credit_limit: number | null; document: string | null }[]).map(
        (c): PosCustomer => ({ id: c.id, name: c.name, balance: Number(c.balance), creditLimit: c.credit_limit === null ? null : Number(c.credit_limit), document: c.document }),
      )}
      sessions={open.map((s) => ({ id: s.id, label: `${s.cash_registers?.name ?? "Caja"} · turno #${s.number}` }))}
      canDiscount={can(ctx, "pos:discount")}
      allowNegativeStock={ctx.org.allow_negative_stock}
    />
  );
}
