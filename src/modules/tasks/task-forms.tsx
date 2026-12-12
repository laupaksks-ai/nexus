"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Check, Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { TASK_KIND, TASK_PRIORITY } from "@/lib/labels";
import { cancelTaskAction, completeTaskAction, createTaskAction, reopenTaskAction, rescheduleTaskAction } from "@/modules/tasks/actions";
import type { Member, TaskKind, TaskPriority, TaskStatus } from "@/types/domain";

export function TaskDialog({
  members,
  defaultDate,
  animal,
  incidentId,
  trigger,
}: {
  members: Member[];
  defaultDate: string;
  animal?: { id: string; label: string } | null;
  incidentId?: string | null;
  trigger?: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(createTaskAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setFieldErrors({});
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <Plus /> Nueva tarea
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Agendar tarea</DialogTitle>
          <DialogDescription>
            {animal ? `Para ${animal.label}. ` : ""}Las vacunaciones y desparasitaciones se agendan según la indicación de un profesional veterinario.
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
          {animal ? <input type="hidden" name="animal_id" value={animal.id} /> : null}
          {incidentId ? <input type="hidden" name="incident_id" value={incidentId} /> : null}
          <FormField label="Tipo" htmlFor="t-kind" error={fieldErrors.kind}>
            <NativeSelect id="t-kind" name="kind" defaultValue="follow_up">
              {(Object.keys(TASK_KIND) as TaskKind[]).map((k) => (
                <option key={k} value={k}>
                  {TASK_KIND[k]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Fecha *" htmlFor="t-date" error={fieldErrors.due_date}>
            <Input id="t-date" name="due_date" type="date" required defaultValue={defaultDate} />
          </FormField>
          <FormField label="Título *" htmlFor="t-title" error={fieldErrors.title} className="sm:col-span-2">
            <Input id="t-title" name="title" required maxLength={160} />
          </FormField>
          <FormField label="Responsable" htmlFor="t-assign" error={fieldErrors.assigned_to}>
            <NativeSelect id="t-assign" name="assigned_to" defaultValue="">
              <option value="">Sin asignar</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name ?? m.email}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Prioridad" htmlFor="t-prio" error={fieldErrors.priority}>
            <NativeSelect id="t-prio" name="priority" defaultValue="normal">
              {(Object.keys(TASK_PRIORITY) as TaskPriority[]).map((p) => (
                <option key={p} value={p}>
                  {TASK_PRIORITY[p].label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Detalle" htmlFor="t-desc" error={fieldErrors.description} className="sm:col-span-2">
            <Textarea id="t-desc" name="description" rows={3} maxLength={2000} />
          </FormField>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>Agendar</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Completar (con nota opcional), cancelar (con motivo), reabrir o reprogramar. */
export function TaskControls({ id, status, dueDate }: { id: string; status: TaskStatus; dueDate: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<"none" | "done" | "cancel" | "date">("none");
  const [date, setDate] = useState(dueDate);
  const done = useServerAction(completeTaskAction.bind(null, id), { onSuccess: () => (setMode("none"), router.refresh()) });
  const cancel = useServerAction(cancelTaskAction.bind(null, id), { onSuccess: () => (setMode("none"), router.refresh()) });
  const reopen = useServerAction(reopenTaskAction, { onSuccess: () => router.refresh() });
  const move = useServerAction(rescheduleTaskAction, { onSuccess: () => (setMode("none"), router.refresh()) });

  if (status !== "pending") {
    return (
      <Button size="sm" variant="ghost" disabled={reopen.pending} onClick={() => void reopen.run(id)}>
        <RotateCcw /> Reabrir
      </Button>
    );
  }
  if (mode === "done" || mode === "cancel") {
    const h = mode === "done" ? done : cancel;
    return (
      <form action={(fd) => void h.run(fd)} className="mt-2 grid w-full gap-2" noValidate>
        <Textarea name="notes" rows={2} maxLength={2000} aria-label={mode === "done" ? "Nota de cumplimiento" : "Motivo de la cancelación"} placeholder={mode === "done" ? "Nota (opcional): qué se hizo, observaciones…" : "Motivo de la cancelación (obligatorio)"} autoFocus />
        {h.fieldErrors.notes ? <p className="text-xs text-destructive">{h.fieldErrors.notes[0]}</p> : null}
        <div className="flex gap-2">
          <SubmitButton pending={h.pending} size="sm" variant={mode === "done" ? "default" : "destructive"}>
            {mode === "done" ? "Confirmar cumplida" : "Cancelar tarea"}
          </SubmitButton>
          <Button type="button" size="sm" variant="ghost" onClick={() => setMode("none")}>
            Volver
          </Button>
        </div>
      </form>
    );
  }
  if (mode === "date") {
    return (
      <div className="mt-2 flex w-full flex-wrap items-center gap-2">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Nueva fecha" className="h-8 w-auto" />
        <Button size="sm" disabled={move.pending || !date} onClick={() => void move.run(id, { due_date: date })}>
          Reprogramar
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setMode("none")}>
          Volver
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-1">
      <Button size="sm" variant="secondary" onClick={() => setMode("done")}>
        <Check /> Cumplida
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setMode("date")}>
        Reprogramar
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setMode("cancel")} aria-label="Cancelar tarea">
        <X />
      </Button>
    </div>
  );
}
