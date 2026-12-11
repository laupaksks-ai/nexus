"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Ban, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { HEALTH_EVENT_KIND, HEALTH_STATUS } from "@/lib/labels";
import { createHealthEventAction, createNoteAction, setHealthStatusAction, voidRecordAction } from "@/modules/health/actions";
import type { HealthEventKind, HealthStatus } from "@/types/domain";

const today = () => new Date().toISOString().slice(0, 10);

const KIND_HINTS: Partial<Record<HealthEventKind, string>> = {
  vaccination: "Registrá el producto y el lote tal como figuran en el envase o la indicación profesional.",
  deworming: "Registrá el producto aplicado según la indicación profesional.",
  treatment:
    "Solo se registran tratamientos indicados por un profesional veterinario. VETGUARD no sugiere medicamentos ni dosis: copiá la indicación tal cual fue prescripta.",
  vet_control: "Registrá la visita o control realizado por el profesional.",
};

/** Alta de vacunación, desparasitación, tratamiento indicado, control, estudio o procedimiento. */
export function HealthEventDialog({ animalId, kind, trigger }: { animalId: string; kind?: HealthEventKind; trigger?: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<HealthEventKind>(kind ?? "vaccination");
  const [clientUuid, setClientUuid] = useState("");
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(createHealthEventAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  const showProduct = selected !== "vet_control";
  const showDose = selected === "vaccination" || selected === "deworming" || selected === "treatment";
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setClientUuid(crypto.randomUUID());
        else setFieldErrors({});
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <Plus /> Registrar {kind ? HEALTH_EVENT_KIND[kind].split(" (")[0].toLowerCase() : "actuación"}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Registrar {HEALTH_EVENT_KIND[selected].split(" (")[0].toLowerCase()}</DialogTitle>
          <DialogDescription>{KIND_HINTS[selected] ?? "Queda en el historial del animal. Si hay un error, se anula con motivo (no se borra)."}</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="animal_id" value={animalId} />
          <input type="hidden" name="client_uuid" value={clientUuid} />
          {kind ? (
            <input type="hidden" name="kind" value={kind} />
          ) : (
            <FormField label="Tipo de actuación" htmlFor="he-kind" error={fieldErrors.kind}>
              <NativeSelect id="he-kind" name="kind" value={selected} onChange={(e) => setSelected(e.target.value as HealthEventKind)}>
                {(Object.keys(HEALTH_EVENT_KIND) as HealthEventKind[]).map((k) => (
                  <option key={k} value={k}>
                    {HEALTH_EVENT_KIND[k]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          )}
          <FormField label="Fecha *" htmlFor="he-date" error={fieldErrors.event_date}>
            <Input id="he-date" name="event_date" type="date" required max={today()} defaultValue={today()} />
          </FormField>
          {showProduct ? (
            <FormField label={selected === "exam" ? "Estudio" : selected === "procedure" ? "Procedimiento" : "Producto"} htmlFor="he-product" error={fieldErrors.product}>
              <Input id="he-product" name="product" maxLength={160} />
            </FormField>
          ) : null}
          {showDose ? (
            <>
              <FormField label="Dosis indicada" htmlFor="he-dose" error={fieldErrors.dose} hint="Tal como figura en la indicación profesional.">
                <Input id="he-dose" name="dose" maxLength={120} />
              </FormField>
              <FormField label="Vía" htmlFor="he-route" error={fieldErrors.route}>
                <Input id="he-route" name="route" maxLength={60} placeholder="Ej.: subcutánea, oral" />
              </FormField>
              <FormField label="Lote / serie" htmlFor="he-batch" error={fieldErrors.batch}>
                <Input id="he-batch" name="batch" maxLength={60} />
              </FormField>
            </>
          ) : null}
          <FormField
            label={selected === "treatment" ? "Profesional que lo indicó *" : "Profesional interviniente"}
            htmlFor="he-prescribed"
            error={fieldErrors.prescribed_by}
            hint={selected === "treatment" ? "Nombre y matrícula." : undefined}
          >
            <Input id="he-prescribed" name="prescribed_by" maxLength={160} required={selected === "treatment"} />
          </FormField>
          <FormField label="Aplicado / realizado por" htmlFor="he-admin" error={fieldErrors.administered_by}>
            <Input id="he-admin" name="administered_by" maxLength={160} />
          </FormField>
          <FormField label="Próxima fecha" htmlFor="he-next" error={fieldErrors.next_due_date} hint="Si la cargás, se agenda automáticamente en el calendario.">
            <Input id="he-next" name="next_due_date" type="date" min={today()} />
          </FormField>
          <FormField label="Observaciones" htmlFor="he-notes" error={fieldErrors.notes} className="sm:col-span-2">
            <Textarea id="he-notes" name="notes" maxLength={4000} rows={3} />
          </FormField>
          <label className="flex items-center gap-2 text-sm text-muted-foreground sm:col-span-2">
            <input type="checkbox" name="complete_tasks" value="1" defaultChecked className="size-4 accent-[var(--primary)]" />
            Marcar como cumplidas las tareas pendientes equivalentes de este animal
          </label>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>Guardar</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Anular con motivo (registro inmutable a partir de entonces). */
export function VoidRecordButton({ table, id, label = "Anular" }: { table: "health_events" | "inspections" | "animal_notes"; id: string; label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(voidRecordAction.bind(null, table, id), {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
          <Ban /> {label}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Anular registro</DialogTitle>
          <DialogDescription>
            El registro no se borra: queda visible en el historial como anulado, con tu nombre, la fecha y el motivo. Esta acción no se puede deshacer.
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
          <FormField label="Motivo de la anulación *" htmlFor={`void-${id}`} error={fieldErrors.reason}>
            <Textarea id={`void-${id}`} name="reason" required minLength={3} maxLength={300} rows={3} placeholder="Ej.: cargado en el animal equivocado" />
          </FormField>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending} variant="destructive">
              Anular registro
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NoteForm({ animalId }: { animalId: string }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const { run, pending, fieldErrors } = useServerAction(createNoteAction, {
    onSuccess: () => {
      formRef.current?.reset();
      router.refresh();
    },
  });
  return (
    <form ref={formRef} action={(fd) => void run(fd)} className="grid gap-3" noValidate>
      <input type="hidden" name="animal_id" value={animalId} />
      <FormField label="Nueva observación" htmlFor="note-body" error={fieldErrors.body}>
        <Textarea id="note-body" name="body" required maxLength={4000} rows={3} placeholder="Lo que observaste hoy: comportamiento, alimentación, cambios…" />
      </FormField>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="is_concern" className="size-4 accent-[var(--warning)]" />
          Marcar como preocupante
        </label>
        <SubmitButton pending={pending} size="sm">
          Guardar observación
        </SubmitButton>
      </div>
    </form>
  );
}

const QUICK_STATUSES: HealthStatus[] = ["healthy", "observation", "sick", "treatment", "isolation"];

export function HealthStatusSelect({ animalId, status }: { animalId: string; status: HealthStatus }) {
  const router = useRouter();
  const { run, pending } = useServerAction(setHealthStatusAction.bind(null, animalId), { onSuccess: () => router.refresh() });
  return (
    <NativeSelect
      aria-label="Cambiar estado sanitario"
      value={status}
      disabled={pending}
      onChange={(e) => {
        const fd = new FormData();
        fd.set("status", e.target.value);
        void run(fd);
      }}
      className="h-8 w-auto text-xs"
    >
      {QUICK_STATUSES.map((s) => (
        <option key={s} value={s}>
          {HEALTH_STATUS[s].label}
        </option>
      ))}
    </NativeSelect>
  );
}
