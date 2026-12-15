"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { saveTemplateAction } from "./actions";
import { TEMPLATE_VARIABLES, renderTemplate, sampleValues, unknownVariables, type TemplateVariable } from "./template";

export interface TemplateRow {
  id: string;
  key: string | null;
  name: string;
  body: string;
  wa_template_name: string | null;
  wa_language: string;
  active: boolean;
}

export function TemplateDialog({ template, businessName, trigger }: { template?: TemplateRow; businessName: string; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(template?.body ?? "Hola {{cliente}}, ");
  const ref = useRef<HTMLTextAreaElement>(null);
  const { run, pending, fieldErrors } = useServerAction(saveTemplateAction.bind(null, template?.id ?? null));
  const unknown = unknownVariables(body);

  const insert = (v: TemplateVariable) => {
    const el = ref.current;
    const token = `{{${v}}}`;
    if (!el) return setBody((b) => b + token);
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{template ? "Editar plantilla" : "Nueva plantilla"}</DialogTitle>
          <DialogDescription>Las variables se completan con los datos reales de la orden al enviar.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3"
          action={async (fd) => {
            fd.set("body", body);
            if ((await run(fd)).ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <FormField label="Nombre" htmlFor="tpl-name" error={fieldErrors.name}>
            <Input id="tpl-name" name="name" defaultValue={template?.name} maxLength={80} required />
          </FormField>
          <FormField label="Mensaje" htmlFor="tpl-body" error={fieldErrors.body ?? (unknown.length ? `Variables desconocidas: ${unknown.map((u) => `{{${u}}}`).join(", ")}` : undefined)}>
            <Textarea id="tpl-body" ref={ref} value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={1024} required />
          </FormField>
          <div className="flex flex-wrap gap-1.5" aria-label="Insertar variable">
            {(Object.keys(TEMPLATE_VARIABLES) as TemplateVariable[]).map((v) => (
              <button
                key={v}
                type="button"
                title={TEMPLATE_VARIABLES[v]}
                onClick={() => insert(v)}
                className="rounded-md border border-border px-2 py-0.5 font-mono text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
              >
                {`{{${v}}}`}
              </button>
            ))}
          </div>
          <div className="rounded-lg border border-border bg-muted/30 p-3">
            <p className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Vista previa con datos de ejemplo</p>
            <p className="whitespace-pre-wrap text-sm">{renderTemplate(body, sampleValues(businessName))}</p>
          </div>
          <details className="rounded-lg border border-border px-3 py-2 text-sm">
            <summary className="cursor-pointer text-muted-foreground">Plantilla aprobada de Meta (para escribir fuera de las 24 h)</summary>
            <p className="mt-2 text-xs text-muted-foreground">
              WhatsApp solo permite texto libre si el cliente te escribió en las últimas 24 h. Para avisos en cualquier momento, creá en Meta una plantilla con el mismo texto
              usando {"{{1}}"}, {"{{2}}"}… en el orden de las variables de arriba, y escribí acá su nombre.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_140px]">
              <FormField label="Nombre en Meta" htmlFor="tpl-wa-name" error={fieldErrors.wa_template_name}>
                <Input id="tpl-wa-name" name="wa_template_name" defaultValue={template?.wa_template_name ?? ""} placeholder="orden_lista" />
              </FormField>
              <FormField label="Idioma" htmlFor="tpl-wa-lang" error={fieldErrors.wa_language}>
                <Input id="tpl-wa-lang" name="wa_language" defaultValue={template?.wa_language ?? "es_AR"} />
              </FormField>
            </div>
          </details>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="active" defaultChecked={template?.active ?? true} className="size-4 accent-[var(--primary)]" />
            Activa
          </label>
          <div>
            <SubmitButton pending={pending} disabled={unknown.length > 0}>
              Guardar plantilla
            </SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
