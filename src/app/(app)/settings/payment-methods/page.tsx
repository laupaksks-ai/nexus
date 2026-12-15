import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { MethodManager } from "@/modules/finance/method-manager";

export const metadata: Metadata = { title: "Medios de pago" };

export default async function PaymentMethodsPage() {
  const ctx = await requireTenant("settings:manage");
  const { data, error } = await ctx.supabase.from("payment_methods").select("id, name, kind, is_active").eq("tenant_id", ctx.tenant.id).order("sort_order");
  if (error) throw error;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Medios de pago</CardTitle>
        <CardDescription>
          Los que se ofrecen al cobrar y al registrar gastos. No se borran porque tienen pagos asociados: si dejás de usar uno, desactivalo. Registrar &quot;Mercado Pago&quot; acá no
          conecta la cuenta: solo identifica cobros que recibiste por ese medio.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <MethodManager methods={data ?? []} editable={ctx.access === "full"} />
      </CardContent>
    </Card>
  );
}
