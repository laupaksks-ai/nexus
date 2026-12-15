import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { requireTenant } from "@/lib/auth/session";
import { getActiveMethods, isCashOpen } from "@/modules/finance/queries";
import { SaleForm } from "@/modules/finance/sale-form";

export const metadata: Metadata = { title: "Nueva venta" };

export default async function NewSalePage() {
  const ctx = await requireTenant("payments:register");
  if (ctx.access !== "full") {
    return <PageHeader eyebrow="Ventas" title="Nueva venta" description="Tu suscripción está vencida: podés consultar, pero no registrar ventas." />;
  }
  const [methods, cashOpen] = await Promise.all([getActiveMethods(ctx), isCashOpen(ctx)]);
  return (
    <>
      <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
        <Link href="/finance/sales">
          <ArrowLeft /> Ventas
        </Link>
      </Button>
      <PageHeader eyebrow="Ventas" title="Nueva venta de mostrador" description="Accesorios, repuestos sueltos o servicios rápidos que se cobran en el momento." />
      <SaleForm methods={methods} cashOpen={cashOpen} />
    </>
  );
}
