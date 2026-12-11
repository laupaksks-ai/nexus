import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can, ROLE_LABELS } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { DeleteOrganizationButton, LeaveOrganizationButton } from "@/modules/settings/danger-zone";
import { OrganizationForm } from "@/modules/settings/organization-form";

export const metadata: Metadata = { title: "Configuración" };

export default async function OrganizationSettingsPage() {
  const ctx = await requireOrg();
  const { org, role } = ctx;
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div>
            <CardTitle>Datos de la organización</CardTitle>
            <CardDescription>Información general usada en los encabezados de informes PDF y en el panel.</CardDescription>
          </div>
          {org.is_demo ? <Badge variant="warning">Demostración</Badge> : null}
        </CardHeader>
        <CardContent>
          <OrganizationForm org={org} readOnly={!can(role, "organization:update")} />
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Resumen</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 text-sm">
            <Row label="Identificador" value={<code className="font-mono text-xs">{org.slug}</code>} />
            <Row label="Tu rol" value={ROLE_LABELS[role]} />
            <Row label="Tipo" value={org.kind ?? "—"} />
            <Row label="Región" value={org.region ?? "—"} />
            <Row label="Creada" value={formatDate(org.created_at)} />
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
            {can(role, "organization:delete") ? <DeleteOrganizationButton orgName={org.name} /> : null}
            {role === "admin" ? (
              <p className="w-full text-xs text-muted-foreground">
                Si sos el único administrador, primero asigná el rol de administrador a otro miembro desde “Equipo”.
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
