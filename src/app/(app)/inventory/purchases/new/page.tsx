import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { PurchaseForm } from "@/modules/finance/purchase-form";
import { getActiveMethods, isCashOpen } from "@/modules/finance/queries";

export const metadata: Metadata = { title: "Nueva compra" };

export default async function NewPurchasePage() {
  const ctx = await requireTenant("inventory:write");
  if (ctx.access !== "full") {
    return <PageHeader eyebrow="Compras" title="Nueva compra" description="Tu suscripción está vencida: podés consultar, pero no registrar compras." />;
  }
  const canPay = can(ctx.role, "expenses:write");
  const [{ data: suppliers }, methods, cashOpen] = await Promise.all([
    ctx.supabase.from("suppliers").select("id, name").eq("tenant_id", ctx.tenant.id).is("archived_at", null).order("name"),
    canPay ? getActiveMethods(ctx) : Promise.resolve([]),
    canPay ? isCashOpen(ctx) : Promise.resolve(false),
  ]);
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/inventory/purchases">
          <ArrowLeft /> Compras
        </Link>
      </Button>
      <PageHeader eyebrow="Compras" title="Registrar compra a proveedor" description="Ingresa el stock, actualiza el costo promedio y, si se pagó, registra el gasto." />
      <PurchaseForm suppliers={suppliers ?? []} methods={methods} cashOpen={cashOpen} today={todayIn(ctx.tenant.timezone)} canPay={canPay} />
    </>
  );
}
