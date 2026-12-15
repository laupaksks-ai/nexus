import type { Metadata } from "next";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { STATUS_LABELS, isRepairStatus } from "@/modules/repairs/status";
import { RuleDialog, type RuleRow } from "@/modules/automations/rule-dialog";
import { DeleteRuleButton, RuleToggle } from "@/modules/automations/rule-controls";

export const metadata: Metadata = { title: "Automatizaciones" };

function describe(rule: RuleRow) {
  const when =
    rule.event === "repair_status_changed"
      ? `Cuando la orden pasa a «${rule.status_filter && isRepairStatus(rule.status_filter) ? STATUS_LABELS[rule.status_filter] : rule.status_filter}»`
      : rule.event === "repair_ready_reminder"
        ? `Si el equipo sigue sin retirar ${rule.days} días después de estar listo`
        : `${rule.days} días antes de que venza la garantía`;
  const delay = rule.delay_minutes > 0 ? ` · espera ${rule.delay_minutes >= 60 ? `${Math.round(rule.delay_minutes / 6) / 10} h` : `${rule.delay_minutes} min`}` : "";
  return when + delay;
}

export default async function AutomationRulesPage() {
  const ctx = await requireTenant("automations:manage");
  const [{ data: rules, error }, { data: templates, error: tErr }] = await Promise.all([
    ctx.supabase
      .from("automation_rules")
      .select("id, key, name, event, status_filter, days, delay_minutes, template_id, enabled, message_templates(name, active)")
      .eq("tenant_id", ctx.tenant.id)
      .order("created_at"),
    ctx.supabase.from("message_templates").select("id, name, active").eq("tenant_id", ctx.tenant.id).order("name"),
  ]);
  if (error) throw error;
  if (tErr) throw tErr;
  const editable = ctx.access === "full";

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Las reglas programadas se revisan cada vez que corre el proceso de envíos (cada pocos minutos).</p>
        {editable ? (
          <RuleDialog
            templates={templates ?? []}
            trigger={
              <Button>
                <Plus /> Nueva regla
              </Button>
            }
          />
        ) : null}
      </div>
      <Card className="gap-0 py-0">
        <ul className="divide-y divide-border">
          {(rules ?? []).map((r) => (
            <li key={r.id} className="flex items-center gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {r.name}
                  {r.key ? null : <Badge variant="outline">Personalizada</Badge>}
                  {r.message_templates && !r.message_templates.active ? <Badge variant="warning">Plantilla desactivada</Badge> : null}
                </p>
                <p className="text-sm text-muted-foreground">{describe(r)}</p>
                <p className="text-xs text-muted-foreground">Plantilla: {r.message_templates?.name ?? "—"}</p>
              </div>
              {editable ? (
                <div className="flex items-center gap-1">
                  <RuleDialog
                    rule={r}
                    templates={templates ?? []}
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label={`Editar ${r.name}`}>
                        <Pencil />
                      </Button>
                    }
                  />
                  {r.key ? null : <DeleteRuleButton id={r.id} name={r.name} />}
                </div>
              ) : null}
              <RuleToggle id={r.id} enabled={r.enabled} name={r.name} disabled={!editable} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
