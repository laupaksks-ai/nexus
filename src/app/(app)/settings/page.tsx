import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { DeleteOrganizationButton, LeaveOrganizationButton } from "@/modules/settings/danger-zone";
import { BusinessRulesForm, OrganizationForm } from "@/modules/settings/organization-form";

export const metadata: Metadata = { title: "Configuración" };

export default async function OrganizationSettingsPage() {
  const ctx = await requireOrg();
  if (!can(ctx, "settings:manage")) redirect("/settings/profile");
  const { org, role } = ctx;
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="grid content-start gap-4 xl:col-span-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Datos del comercio</CardTitle>
              <CardDescription>Se muestran en los comprobantes internos y en el panel.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <OrganizationForm org={org} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Reglas del negocio y notificaciones</CardTitle>
              <CardDescription>Controles de stock, vencimientos, fiados, arqueo de caja y alertas.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <BusinessRulesForm org={org} />
          </CardContent>
        </Card>
      </div>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Resumen</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row label="Identificador" value={<code className="font-mono text-xs">{org.slug}</code>} />
            <Row label="Tu rol" value={ROLE_LABELS[role]} />
            <Row label="Moneda" value="Pesos (ARS)" />
            <Row label="Creado" value={formatDate(org.created_at)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Facturación electrónica</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            KIOSKO NEXUS emite <strong className="text-foreground">comprobantes internos</strong>, que no son válidos como factura. La integración con ARCA (ex AFIP) para
            facturación electrónica está prevista en la arquitectura y se habilitará solo cuando esté implementada y verificada.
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
            <LeaveOrganizationButton orgName={org.name} />
            {can(ctx, "members:manage") ? <DeleteOrganizationButton orgName={org.name} /> : null}
            {role === "admin" ? (
              <p className="w-full text-xs text-muted-foreground">Si sos el único administrador, primero asigná ese rol a otro usuario desde “Usuarios”.</p>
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
