import type { Metadata } from "next";
import { BadgeCheck, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { addDays, todayIn } from "@/lib/dates";
import { formatDateTime } from "@/lib/format";
import { getEstablishments, getMembers, memberName } from "@/server/lookups";

export const metadata: Metadata = { title: "Informes" };

const FROM_RECORD = [
  { key: "animal", title: "Ficha sanitaria del animal", where: "Desde la ficha del animal → Informe PDF." },
  { key: "inspection", title: "Informe de inspección o relevamiento de bioseguridad", where: "Desde el detalle de cada inspección." },
  { key: "incident", title: "Informe de caso sanitario", where: "Desde el detalle de cada caso." },
  { key: "analysis", title: "Análisis de VETGUARD Intelligence", where: "Desde cada análisis guardado." },
];

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const verify = typeof sp.verify === "string" ? sp.verify.trim().toUpperCase().slice(0, 20) : "";
  const today = todayIn(ctx.org.timezone);
  const monthAgo = addDays(today, -30);
  const establishments = (await getEstablishments(ctx)).filter((e) => e.active);
  const canVerify = can(ctx.role, "audit:read");

  let verification: { found: boolean; at?: string; by?: string; report?: string; entity?: string | null } | null = null;
  if (verify && canVerify && /^[0-9A-F-]{6,20}$/.test(verify)) {
    const { data } = await ctx.supabase
      .from("audit_logs")
      .select("created_at, actor_id, metadata, entity_type, entity_id")
      .eq("org_id", ctx.org.id)
      .eq("action", "report.generated")
      .eq("metadata->>code", verify)
      .maybeSingle();
    const members = data ? await getMembers(ctx) : [];
    verification = data
      ? { found: true, at: formatDateTime(data.created_at, ctx.org.timezone), by: memberName(members, data.actor_id), report: (data.metadata as { report?: string }).report, entity: data.entity_id }
      : { found: false };
  }

  const periodForm = (type: string, title: string, description: string, withEst: boolean) => (
    <Card key={type}>
      <CardHeader>
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <form action={`/api/reports/${type}`} method="get" target="_blank" className="flex flex-wrap items-end gap-2">
          {type !== "biosecurity" ? (
            <>
              <label className="grid gap-1 text-xs text-muted-foreground">
                Desde
                <Input type="date" name="from" defaultValue={monthAgo} max={today} className="h-9 w-auto" />
              </label>
              <label className="grid gap-1 text-xs text-muted-foreground">
                Hasta
                <Input type="date" name="to" defaultValue={today} max={today} className="h-9 w-auto" />
              </label>
            </>
          ) : null}
          {withEst ? (
            <label className="grid gap-1 text-xs text-muted-foreground">
              Establecimiento
              <NativeSelect name="establishment" defaultValue="" className="h-9 w-auto max-w-56">
                <option value="">Todos</option>
                {establishments.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : null}
          <Button type="submit" size="sm" className="h-9">
            <FileText /> Generar PDF
          </Button>
        </form>
      </CardContent>
    </Card>
  );

  return (
    <>
      <PageHeader
        eyebrow="Recursos"
        title="Informes"
        description="Informes PDF con diseño institucional: fecha, responsable, código de verificación, espacio para observaciones y firma. Cada emisión queda registrada en la auditoría."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {periodForm("period", "Resumen sanitario del período", "Indicadores, especies, signos frecuentes, animales recurrentes y brotes sospechados.", false)}
        {periodForm("vaccination", "Plan sanitario: vacunaciones y desparasitaciones", "Aplicaciones registradas y pendientes, por establecimiento.", true)}
        {periodForm("biosecurity", "Informe de bioseguridad", "Cumplimiento del último relevamiento por establecimiento y puntos a corregir.", true)}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Situación sanitaria de un establecimiento</CardTitle>
              <CardDescription>Animales, seguimiento, casos activos, tareas y bioseguridad.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <form action="/api/reports/establishment" method="get" target="_blank" className="flex flex-wrap items-end gap-2">
              <label className="grid gap-1 text-xs text-muted-foreground">
                Establecimiento
                <NativeSelect name="id" required defaultValue={establishments[0]?.id} className="h-9 w-auto max-w-64">
                  {establishments.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <Button type="submit" size="sm" className="h-9" disabled={!establishments.length}>
                <FileText /> Generar PDF
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Informes de registros individuales</h2>
      <Card>
        <CardContent className="grid gap-3 pt-6 sm:grid-cols-2">
          {FROM_RECORD.map((r) => (
            <div key={r.key}>
              <p className="font-medium">{r.title}</p>
              <p className="text-sm text-muted-foreground">{r.where}</p>
            </div>
          ))}
        </CardContent>
      </Card>

      {canVerify ? (
        <>
          <h2 className="mb-3 mt-8 text-lg font-semibold">Verificar un informe</h2>
          <Card>
            <CardContent className="grid gap-3 pt-6">
              <form method="get" className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Código de verificación
                  <Input name="verify" defaultValue={verify} placeholder="XXXX-XXXX-XXXX" className="h-9 w-56 font-mono uppercase" />
                </label>
                <Button type="submit" variant="outline" size="sm" className="h-9">
                  <BadgeCheck /> Verificar
                </Button>
              </form>
              {verification ? (
                verification.found ? (
                  <p className="text-sm text-emerald-300">
                    Informe auténtico: emitido el {verification.at} por {verification.by} ({verification.report}).
                  </p>
                ) : (
                  <p className="text-sm text-destructive">No existe un informe emitido con ese código en esta organización.</p>
                )
              ) : null}
            </CardContent>
          </Card>
        </>
      ) : null}
    </>
  );
}
