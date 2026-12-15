import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { PolicyManager } from "@/modules/warranties/policy-manager";

export const metadata: Metadata = { title: "Políticas de garantía" };

export default async function WarrantyPoliciesPage() {
  const ctx = await requireTenant("settings:manage");
  const { data } = await ctx.supabase
    .from("warranty_policies")
    .select("id, name, service_type, days, conditions, is_default, is_active")
    .eq("tenant_id", ctx.tenant.id)
    .order("is_active", { ascending: false })
    .order("days");
  return (
    <Card>
      <CardHeader>
        <CardTitle>Políticas de garantía</CardTitle>
        <CardDescription>Se eligen al recibir el equipo. Al entregar, la garantía se emite con los días y condiciones de la política.</CardDescription>
      </CardHeader>
      <CardContent>
        <PolicyManager policies={data ?? []} editable={ctx.access === "full"} />
      </CardContent>
    </Card>
  );
}
