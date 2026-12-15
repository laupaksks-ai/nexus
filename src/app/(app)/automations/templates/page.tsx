import type { Metadata } from "next";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { TemplateToggle } from "@/modules/automations/rule-controls";
import { TemplateDialog } from "@/modules/automations/template-dialog";

export const metadata: Metadata = { title: "Plantillas de mensajes" };

export default async function TemplatesPage() {
  const ctx = await requireTenant("automations:manage");
  const { data, error } = await ctx.supabase
    .from("message_templates")
    .select("id, key, name, body, wa_template_name, wa_language, active")
    .eq("tenant_id", ctx.tenant.id)
    .order("created_at");
  if (error) throw error;
  const editable = ctx.access === "full";

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Las plantillas no se borran porque quedan en el historial de envíos: desactivá las que no uses.</p>
        {editable ? (
          <TemplateDialog
            businessName={ctx.tenant.name}
            trigger={
              <Button>
                <Plus /> Nueva plantilla
              </Button>
            }
          />
        ) : null}
      </div>
      <Card className="gap-0 py-0">
        <ul className="divide-y divide-border">
          {(data ?? []).map((t) => (
            <li key={t.id} className="flex items-start gap-4 px-5 py-4">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {t.name}
                  {t.wa_template_name ? <Badge variant="secondary">Meta: {t.wa_template_name}</Badge> : null}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{t.body}</p>
              </div>
              {editable ? (
                <TemplateDialog
                  template={t}
                  businessName={ctx.tenant.name}
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Editar ${t.name}`}>
                      <Pencil />
                    </Button>
                  }
                />
              ) : null}
              <TemplateToggle id={t.id} active={t.active} name={t.name} disabled={!editable} />
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
