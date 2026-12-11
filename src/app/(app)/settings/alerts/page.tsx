import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { RuleEditor } from "@/modules/alerts/rule-forms";
import type { AlertRule } from "@/types/domain";

export const metadata: Metadata = { title: "Reglas de alerta" };

export default async function AlertRulesPage() {
  const ctx = await requireOrg();
  const { data, error } = await ctx.supabase.from("alert_rules").select("*").eq("org_id", ctx.org.id).order("category", { ascending: false }).order("name");
  if (error) throw error;
  const rules = (data ?? []) as AlertRule[];
  const canEdit = can(ctx.role, "alert_rules:manage");
  const groups = [
    { key: "operational", title: "Reglas operativas", description: "Vencimientos y estados cargados por personas. No interpretan datos clínicos." },
    {
      key: "clinical",
      title: "Criterios clínicos",
      description:
        "Vienen desactivados. Solo se activan registrando la revisión de un profesional veterinario (nombre y matrícula). Si se cambian los umbrales, la revisión caduca y el criterio se desactiva.",
    },
  ] as const;
  return (
    <div className="grid gap-4">
      {!canEdit ? <p className="text-sm text-muted-foreground">Solo los administradores pueden modificar las reglas.</p> : null}
      {groups.map((g) => (
        <Card key={g.key}>
          <CardHeader>
            <div>
              <CardTitle>{g.title}</CardTitle>
              <CardDescription>{g.description}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {rules
              .filter((r) => r.category === g.key)
              .map((r) => (
                <div key={r.id} className="grid gap-3 py-4 first:pt-0 last:pb-0">
                  <div>
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {r.name}
                      {r.enabled ? <Badge variant="success">Activa</Badge> : <Badge variant="outline">Inactiva</Badge>}
                      {r.category === "clinical" && r.reviewed_at ? (
                        <Badge variant="info">
                          Revisada por {r.reviewed_by_name} · mat. {r.reviewed_license} · {formatDateTime(r.reviewed_at, ctx.org.timezone)}
                        </Badge>
                      ) : r.category === "clinical" ? (
                        <Badge variant="warning">Sin revisión veterinaria</Badge>
                      ) : null}
                    </p>
                    <p className="text-sm text-muted-foreground">{r.description}</p>
                  </div>
                  <RuleEditor rule={r} canEdit={canEdit} />
                </div>
              ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
