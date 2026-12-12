"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { INCIDENT_STATUS, SEVERITY } from "@/lib/labels";
import { addIncidentUpdateAction, updateIncidentFlagsAction, updateIncidentStatusAction } from "@/modules/incidents/actions";
import type { IncidentStatus, Member, Severity } from "@/types/domain";

export function IncidentStatusForm({ id, status }: { id: string; status: IncidentStatus }) {
  const router = useRouter();
  const [next, setNext] = useState<IncidentStatus>(status);
  const ref = useRef<HTMLFormElement>(null);
  const { run, pending, fieldErrors } = useServerAction(updateIncidentStatusAction.bind(null, id), {
    onSuccess: () => {
      ref.current?.reset();
      router.refresh();
    },
  });
  const needsResolution = next === "resolved" || next === "closed";
  return (
    <form ref={ref} action={(fd) => void run(fd)} className="grid gap-3" noValidate>
      <FormField label="Estado" htmlFor="inc-status" error={fieldErrors.status}>
        <NativeSelect id="inc-status" name="status" value={next} onChange={(e) => setNext(e.target.value as IncidentStatus)}>
          {(Object.keys(INCIDENT_STATUS) as IncidentStatus[]).map((s) => (
            <option key={s} value={s}>
              {INCIDENT_STATUS[s].label}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {needsResolution ? (
        <FormField label="Resolución *" htmlFor="inc-resolution" error={fieldErrors.resolution} hint="Cómo terminó el caso y, si corresponde, qué indicó el profesional.">
          <Textarea id="inc-resolution" name="resolution" rows={3} maxLength={4000} />
        </FormField>
      ) : null}
      <FormField label="Nota (opcional)" htmlFor="inc-note" error={fieldErrors.note}>
        <Textarea id="inc-note" name="note" rows={2} maxLength={4000} />
      </FormField>
      <SubmitButton pending={pending} size="sm" disabled={next === status && !needsResolution}>
        Actualizar estado
      </SubmitButton>
    </form>
  );
}

export function IncidentUpdateForm({ id }: { id: string }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const { run, pending, fieldErrors } = useServerAction(addIncidentUpdateAction.bind(null, id), {
    onSuccess: () => {
      ref.current?.reset();
      router.refresh();
    },
  });
  return (
    <form ref={ref} action={(fd) => void run(fd)} className="grid gap-2" noValidate>
      <FormField label="Agregar seguimiento" htmlFor="inc-upd" error={fieldErrors.body}>
        <Textarea id="inc-upd" name="body" rows={3} maxLength={4000} placeholder="Evolución, indicaciones recibidas, medidas tomadas…" />
      </FormField>
      <div>
        <SubmitButton pending={pending} size="sm">
          Agregar a la bitácora
        </SubmitButton>
      </div>
    </form>
  );
}

export function IncidentFlagsForm({
  id,
  members,
  initial,
}: {
  id: string;
  members: Member[];
  initial: { assigned_to: string | null; severity: Severity; suspected_outbreak: boolean; zoonotic_suspicion: boolean; vet_notified: boolean; vet_name: string | null };
}) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const { run, pending } = useServerAction(updateIncidentFlagsAction, { onSuccess: () => router.refresh() });
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  return (
    <div className="grid gap-3 text-sm">
      <FormField label="Responsable" htmlFor="inc-assign">
        <NativeSelect id="inc-assign" value={v.assigned_to ?? ""} onChange={(e) => setV({ ...v, assigned_to: e.target.value || null })}>
          <option value="">Sin asignar</option>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.full_name ?? m.email}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      <FormField label="Severidad" htmlFor="inc-sev2">
        <NativeSelect id="inc-sev2" value={v.severity} onChange={(e) => setV({ ...v, severity: e.target.value as Severity })}>
          {(Object.keys(SEVERITY) as Severity[]).map((s) => (
            <option key={s} value={s}>
              {SEVERITY[s].label}
            </option>
          ))}
        </NativeSelect>
      </FormField>
      {(
        [
          ["suspected_outbreak", "Sospecha de brote"],
          ["zoonotic_suspicion", "Posible riesgo para personas (zoonosis)"],
          ["vet_notified", "Profesional veterinario notificado"],
        ] as const
      ).map(([k, l]) => (
        <label key={k} className="flex items-center gap-2">
          <input type="checkbox" checked={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.checked })} className="size-4 accent-[var(--primary)]" />
          {l}
        </label>
      ))}
      {v.vet_notified ? <Input aria-label="Profesional notificado" value={v.vet_name ?? ""} onChange={(e) => setV({ ...v, vet_name: e.target.value })} maxLength={160} placeholder="Nombre y matrícula del profesional" /> : null}
      <div>
        <Button size="sm" variant="secondary" disabled={!dirty || pending} onClick={() => void run(id, v)}>
          Guardar cambios
        </Button>
      </div>
    </div>
  );
}
