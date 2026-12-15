import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { DeleteTenantButton, LeaveTenantButton } from "@/modules/settings/danger-zone";
import { TenantForm } from "@/modules/settings/tenant-form";
import type { Tenant } from "@/types/domain";

export const metadata: Metadata = { title: "Configuración del negocio" };

export default async function TenantSettingsPage() {
  const ctx = await requireTenant();
  const { supabase, role } = ctx;
  const { data, error } = await supabase
    .from("tenants")
    .select("id, name, slug, legal_name, tax_id, phone, email, address, city, province, country, currency, timezone, order_prefix, receipt_terms, is_demo, status, created_at")
    .eq("id", ctx.tenant.id)
    .single();
  if (error) throw error;
  const tenant = data as Tenant;
  const editable = can(role, "settings:manage") && ctx.access === "full";

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div>
            <CardTitle>Datos del negocio</CardTitle>
            <CardDescription>Aparecen en los comprobantes de recepción y entrega, y en el portal del cliente.</CardDescription>
          </div>
          {tenant.is_demo ? <Badge variant="warning">Demostración</Badge> : null}
        </CardHeader>
        <CardContent>
          <TenantForm tenant={tenant} readOnly={!editable} />
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Resumen</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row label="Identificador" value={<code className="font-mono text-xs">{tenant.slug}</code>} />
            <Row label="Tu rol" value={ROLE_LABELS[role]} />
            <Row label="Moneda" value={tenant.currency} />
            <Row label="Alta" value={formatDate(tenant.created_at)} />
          </CardContent>
        </Card>

        <Card className="border-destructive/30">
          <CardHeader>
            <div>
              <CardTitle>Zona de riesgo</CardTitle>
              <CardDescription>Acciones irreversibles.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {role !== "owner" ? <LeaveTenantButton tenantName={tenant.name} /> : null}
            {can(role, "billing:manage") ? <DeleteTenantButton tenantName={tenant.name} /> : null}
            {role === "owner" ? (
              <p className="w-full text-xs text-muted-foreground">
                Para dejar el negocio, primero asigná el rol de propietario a otra persona desde “Empleados”.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  );
}
