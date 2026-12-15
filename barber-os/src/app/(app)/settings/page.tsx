import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { TenantSettingsForm } from "@/modules/tenants/tenant-forms";

export const metadata: Metadata = { title: "Barbería" };

export default async function TenantSettingsPage() {
  const ctx = await requireTenant();
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Datos de la barbería</CardTitle>
        <CardDescription>Se muestran a tus clientes en el enlace de reservas y en las confirmaciones.</CardDescription>
      </CardHeader>
      <CardContent>
        <TenantSettingsForm key={ctx.tenant.id} tenant={ctx.tenant} canEdit={can(ctx.role, "tenant:update")} appUrl={publicEnv().NEXT_PUBLIC_APP_URL} />
      </CardContent>
    </Card>
  );
}
