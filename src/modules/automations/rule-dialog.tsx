"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { REPAIR_STATUSES, STATUS_LABELS } from "@/modules/repairs/status";
import { saveRuleAction } from "./actions";
import { EVENT_LABELS, RULE_EVENTS, type RuleEvent } from "./schema";

export interface RuleRow {
  id: string;
  key: string | null;
  name: string;
  event: RuleEvent;
  status_filter: string | null;
  days: number | null;
  delay_minutes: number;
  template_id: string;
  enabled: boolean;
}

export function RuleDialog({ rule, templates, trigger }: { rule?: RuleRow; templates: { id: string; name: string; active: boolean }[]; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [event, setEvent] = useState<RuleEvent>(rule?.event ?? "repair_status_changed");
  const { run, pending, fieldErrors } = useServerAction(saveRuleAction.bind(null, rule?.id ?? null));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{rule ? "Editar regla" : "Nueva regla"}</DialogTitle>
          <DialogDescription>Qué mensaje se envía y cuándo. Solo se envía a clientes con celular que no pidieron dejar de recibir mensajes.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3 sm:grid-cols-2"
          action={async (fd) => {
            if ((await run(fd)).ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <FormField label="Nombre" htmlFor="rule-name" error={fieldErrors.name} className="sm:col-span-2">
            <Input id="rule-name" name="name" defaultValue={rule?.name} maxLength={80} required />
          </FormField>
          <FormField label="Cuándo" htmlFor="rule-event" error={fieldErrors.event} className="sm:col-span-2">
            <NativeSelect id="rule-event" name="event" value={event} onChange={(e) => setEvent(e.target.value as RuleEvent)} disabled={Boolean(rule)}>
              {RULE_EVENTS.map((ev) => (
                <option key={ev} value={ev}>
                  {EVENT_LABELS[ev]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {rule ? <input type="hidden" name="event" value={event} /> : null}
          {event === "repair_status_changed" ? (
            <FormField label="La orden pasa a" htmlFor="rule-status" error={fieldErrors.status_filter}>
              <NativeSelect id="rule-status" name="status_filter" defaultValue={rule?.status_filter ?? "ready"}>
                {REPAIR_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : (
            <FormField
              label={event === "warranty_expiring" ? "Días antes del vencimiento" : "Días sin retirar"}
              htmlFor="rule-days"
              error={fieldErrors.days}
            >
              <Input id="rule-days" name="days" type="number" min={1} max={365} defaultValue={rule?.days ?? (event === "warranty_expiring" ? 7 : 3)} required />
            </FormField>
          )}
          <FormField label="Esperar (minutos)" htmlFor="rule-delay" error={fieldErrors.delay_minutes} hint="0 = enviar enseguida.">
            <Input id="rule-delay" name="delay_minutes" type="number" min={0} max={10080} defaultValue={rule?.delay_minutes ?? 0} />
          </FormField>
          <FormField label="Plantilla" htmlFor="rule-template" error={fieldErrors.template_id} className="sm:col-span-2">
            <NativeSelect id="rule-template" name="template_id" defaultValue={rule?.template_id ?? templates.find((t) => t.active)?.id}>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.active ? "" : " (desactivada)"}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="enabled" defaultChecked={rule?.enabled ?? true} className="size-4 accent-[var(--primary)]" />
            Activa
          </label>
          <div className="sm:col-span-2">
            <SubmitButton pending={pending}>Guardar regla</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
