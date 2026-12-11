"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { BellPlus, Check, Hand, RefreshCw, RotateCcw, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { ALERT_SEVERITY, ALERT_STATUS } from "@/lib/labels";
import { createManualAlertAction, quickAlertStatusAction, refreshAlertsAction, updateAlertAction } from "@/modules/alerts/actions";
import type { AlertSeverity, AlertStatus, Member } from "@/types/domain";

export function RefreshAlertsButton() {
  const router = useRouter();
  const { run, pending } = useServerAction(refreshAlertsAction, { onSuccess: () => router.refresh() });
  return (
    <Button variant="outline" disabled={pending} onClick={() => void run()}>
      <RefreshCw className={pending ? "animate-spin" : undefined} /> Recalcular
    </Button>
  );
}

export function AlertQuickActions({ id, status }: { id: string; status: AlertStatus }) {
  const router = useRouter();
  const { run, pending } = useServerAction(quickAlertStatusAction, { onSuccess: () => router.refresh() });
  if (status === "resolved" || status === "dismissed") {
    return (
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(id, "open")}>
        <RotateCcw /> Reabrir
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap gap-1">
      {status === "open" ? (
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(id, "acknowledged")}>
          <Hand /> Tomar
        </Button>
      ) : null}
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => void run(id, "resolved")}>
        <Check /> Resolver
      </Button>
    </div>
  );
}

export function AlertManageDialog({
  id,
  members,
  initial,
}: {
  id: string;
  members: Member[];
  initial: { status: AlertStatus; assigned_to: string | null; due_date: string | null; notes: string | null };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(updateAlertAction.bind(null, id), {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" aria-label="Gestionar alerta">
          <SlidersHorizontal />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Gestionar alerta</DialogTitle>
          <DialogDescription>Asigná un responsable, una fecha límite y dejá constancia de lo actuado.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField label="Estado" htmlFor="al-status" error={fieldErrors.status}>
            <NativeSelect id="al-status" name="status" defaultValue={initial.status}>
              {(Object.keys(ALERT_STATUS) as AlertStatus[]).map((s) => (
                <option key={s} value={s}>
                  {ALERT_STATUS[s]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Responsable" htmlFor="al-assign" error={fieldErrors.assigned_to}>
            <NativeSelect id="al-assign" name="assigned_to" defaultValue={initial.assigned_to ?? ""}>
              <option value="">Sin asignar</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name ?? m.email}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Fecha límite" htmlFor="al-due" error={fieldErrors.due_date}>
            <Input id="al-due" name="due_date" type="date" defaultValue={initial.due_date ?? ""} />
          </FormField>
          <FormField label="Notas" htmlFor="al-notes" error={fieldErrors.notes} className="sm:col-span-2" hint="Una alerta descartada no se vuelve a generar por la misma causa.">
            <Textarea id="al-notes" name="notes" rows={3} maxLength={2000} defaultValue={initial.notes ?? ""} />
          </FormField>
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

export function ManualAlertDialog({ members, establishments }: { members: Member[]; establishments: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(createManualAlertAction, {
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
        <Button>
          <BellPlus /> Nueva alerta
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Nueva alerta manual</DialogTitle>
          <DialogDescription>Para avisos operativos del equipo. Si hay un animal con signos graves, registrá un caso y contactá al profesional veterinario.</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField label="Título *" htmlFor="ma-title" error={fieldErrors.title} className="sm:col-span-2">
            <Input id="ma-title" name="title" maxLength={200} required />
          </FormField>
          <FormField label="Nivel" htmlFor="ma-sev" error={fieldErrors.severity}>
            <NativeSelect id="ma-sev" name="severity" defaultValue="moderate">
              {(Object.keys(ALERT_SEVERITY) as AlertSeverity[]).map((s) => (
                <option key={s} value={s}>
                  {ALERT_SEVERITY[s].label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Fecha límite" htmlFor="ma-due" error={fieldErrors.due_date}>
            <Input id="ma-due" name="due_date" type="date" />
          </FormField>
          <FormField label="Responsable" htmlFor="ma-assign" error={fieldErrors.assigned_to}>
            <NativeSelect id="ma-assign" name="assigned_to" defaultValue="">
              <option value="">Sin asignar</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name ?? m.email}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Establecimiento" htmlFor="ma-est" error={fieldErrors.establishment_id}>
            <NativeSelect id="ma-est" name="establishment_id" defaultValue="">
              <option value="">—</option>
              {establishments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Detalle" htmlFor="ma-detail" error={fieldErrors.detail} className="sm:col-span-2">
            <Textarea id="ma-detail" name="detail" rows={3} maxLength={2000} />
          </FormField>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>Crear alerta</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
