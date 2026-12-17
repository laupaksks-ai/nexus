import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOrg } from "@/lib/auth/session";
import { CategoriesManager, PaymentMethodsManager } from "@/modules/settings/payments-manager";
import type { Category, PaymentMethod } from "@/types/domain";

export const metadata: Metadata = { title: "Medios de pago y categorías" };

export default async function PaymentsSettingsPage() {
  const ctx = await requireOrg("settings:manage");
  const [{ data: methods }, { data: categories }] = await Promise.all([
    ctx.supabase.from("payment_methods").select("id, name, kind, active, sort_order").eq("org_id", ctx.org.id).order("sort_order"),
    ctx.supabase.from("categories").select("id, name, color").eq("org_id", ctx.org.id).order("name"),
  ]);
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Medios de pago</CardTitle>
            <CardDescription>
              Solo el efectivo entra al cajón y admite vuelto. El fiado genera deuda en la cuenta del cliente. Los medios usados no se borran: se desactivan.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <PaymentMethodsManager methods={(methods ?? []) as PaymentMethod[]} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Categorías de productos</CardTitle>
            <CardDescription>Ordenan el catálogo, los filtros del punto de venta y las estadísticas por categoría.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <CategoriesManager categories={(categories ?? []) as Category[]} />
        </CardContent>
      </Card>
    </div>
  );
}
