"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Archive, CalendarPlus, Pencil, Plus, ShieldCheck, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { PROTOCOL_KIND } from "@/lib/labels";
import { generateProtocolTasksAction, saveProtocolAction, setProtocolStatusAction, validateProtocolAction } from "@/modules/protocols/actions";
import type { Protocol } from "@/types/domain";

export function ProtocolDialog({ protocol, species }: { protocol?: Protocol; species: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(saveProtocolAction.bind(null, protocol?.id ?? null), {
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
        {protocol ? (
          <Button size="sm" variant="ghost">
            <Pencil /> Editar
          </Button>
        ) : (
          <Button>
            <Plus /> Nuevo protocolo
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{protocol ? "Editar protocolo" : "Nuevo protocolo"}</DialogTitle>
          <DialogDescription>
            Transcribí el esquema indicado por el profesional veterinario. Se guarda como borrador; solo genera tareas después de registrar la validación.
            {protocol?.status === "validated" ? " Modificar el esquema anula la validación vigente." : ""}
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField label="Nombre *" htmlFor="p-name" error={fieldErrors.name} className="sm:col-span-2">
            <Input id="p-name" name="name" required maxLength={120} defaultValue={protocol?.name} placeholder="Ej.: Vacunación anual — caninos adultos" />
          </FormField>
          <FormField label="Especie *" htmlFor="p-species" error={fieldErrors.species_id}>
            <NativeSelect id="p-species" name="species_id" defaultValue={protocol?.species_id ?? species[0]?.id}>
              {species.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Tipo *" htmlFor="p-kind" error={fieldErrors.kind}>
            <NativeSelect id="p-kind" name="kind" defaultValue={protocol?.kind ?? "vaccination"}>
              {Object.entries(PROTOCOL_KIND).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Repetir cada (días) *" htmlFor="p-interval" error={fieldErrors.interval_days}>
            <Input id="p-interval" name="interval_days" type="number" min={1} max={3650} required defaultValue={protocol?.interval_days ?? 365} />
          </FormField>
          <FormField label="Producto indicado" htmlFor="p-product" error={fieldErrors.product_hint} hint="Tal como lo indicó el profesional.">
            <Input id="p-product" name="product_hint" maxLength={160} defaultValue={protocol?.product_hint ?? ""} />
          </FormField>
          <FormField label="Edad mínima (días)" htmlFor="p-min" error={fieldErrors.min_age_days}>
            <Input id="p-min" name="min_age_days" type="number" min={0} defaultValue={protocol?.min_age_days ?? 0} />
          </FormField>
          <FormField label="Edad máxima (días)" htmlFor="p-max" error={fieldErrors.max_age_days}>
            <Input id="p-max" name="max_age_days" type="number" min={0} defaultValue={protocol?.max_age_days ?? ""} />
          </FormField>
          <FormField label="Contexto de aplicación" htmlFor="p-context" error={fieldErrors.context} className="sm:col-span-2" hint="Ej.: zona endémica, animales en tránsito, refugio.">
            <Input id="p-context" name="context" maxLength={300} defaultValue={protocol?.context ?? ""} />
          </FormField>
          <FormField label="Descripción" htmlFor="p-desc" error={fieldErrors.description} className="sm:col-span-2">
            <Textarea id="p-desc" name="description" rows={3} maxLength={4000} defaultValue={protocol?.description ?? ""} />
          </FormField>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <SubmitButton pending={pending}>Guardar borrador</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ValidateProtocolDialog({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ name: "", license: "", confirm: false });
  const { run, pending, fieldErrors } = useServerAction(validateProtocolAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <ShieldCheck /> Registrar validación
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Validación veterinaria</DialogTitle>
          <DialogDescription>Registrá al profesional que revisó y aprobó este protocolo. Queda en la auditoría y en las tareas que genere.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <FormField label="Profesional veterinario *" htmlFor="pv-name" error={fieldErrors.name}>
            <Input id="pv-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={160} />
          </FormField>
          <FormField label="Matrícula *" htmlFor="pv-license" error={fieldErrors.license}>
            <Input id="pv-license" value={v.license} onChange={(e) => setV({ ...v, license: e.target.value })} maxLength={60} />
          </FormField>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.checked })} className="mt-0.5 size-4 accent-[var(--primary)]" />
            Confirmo que el profesional revisó y aprobó el esquema, el producto y los intervalos.
          </label>
          {fieldErrors.confirm ? <p className="text-xs text-destructive">{fieldErrors.confirm[0]}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancelar
          </Button>
          <Button disabled={pending} onClick={() => void run(id, v)}>
            Validar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ProtocolStatusButton({ id, to }: { id: string; to: "draft" | "archived" }) {
  const router = useRouter();
  const { run, pending } = useServerAction(setProtocolStatusAction, { onSuccess: () => router.refresh() });
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(id, to)}>
      {to === "archived" ? <Archive /> : <Undo2 />} {to === "archived" ? "Archivar" : "Volver a borrador"}
    </Button>
  );
}

export function GenerateTasksButton({ id }: { id: string }) {
  const router = useRouter();
  const [horizon, setHorizon] = useState(60);
  const { run, pending } = useServerAction(generateProtocolTasksAction, { onSuccess: () => router.refresh() });
  return (
    <div className="flex items-center gap-1">
      <NativeSelect value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} aria-label="Horizonte" className="h-8 w-auto">
        <option value={30}>30 días</option>
        <option value={60}>60 días</option>
        <option value={90}>90 días</option>
        <option value={180}>180 días</option>
      </NativeSelect>
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => void run(id, horizon)}>
        <CalendarPlus /> Agendar tareas
      </Button>
    </div>
  );
}
