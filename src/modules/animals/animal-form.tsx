"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { HEALTH_STATUS, SEX_LABELS } from "@/lib/labels";
import { checkDuplicatesAction, createAnimalAction, updateAnimalAction } from "@/modules/animals/actions";
import type { Animal, Establishment, HealthStatus, Member, Species } from "@/types/domain";
import type { DuplicateCandidate } from "@/server/animals";

const EDITABLE_STATUSES: HealthStatus[] = (Object.keys(HEALTH_STATUS) as HealthStatus[]).filter((s) => s !== "deceased" && s !== "transferred");

export function AnimalForm({
  animal,
  species,
  establishments,
  members,
  canEditCode,
  defaults,
}: {
  animal?: Animal;
  species: Species[];
  establishments: Establishment[];
  members: Member[];
  canEditCode: boolean;
  defaults?: { species_id?: string; establishment_id?: string; tag_number?: string };
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [dups, setDups] = useState<DuplicateCandidate[]>([]);
  const action = animal ? updateAnimalAction.bind(null, animal.id) : createAnimalAction;
  const { run, pending, fieldErrors } = useServerAction(action, {
    onSuccess: (data) => {
      router.push(`/animals/${data.id}`);
      router.refresh();
    },
  });

  const checkDuplicates = useCallback(async () => {
    const f = formRef.current;
    if (!f) return;
    const fd = new FormData(f);
    const get = (k: string) => String(fd.get(k) ?? "").trim() || null;
    const res = await checkDuplicatesAction({
      name: get("name"),
      tag_number: get("tag_number"),
      microchip: get("microchip"),
      species_id: get("species_id"),
      establishment_id: get("establishment_id"),
      exclude: animal?.id ?? null,
    });
    if (res.ok) setDups(res.data);
  }, [animal?.id]);

  const activeSpecies = species.filter((s) => s.active || s.id === animal?.species_id);
  const activeEst = establishments.filter((e) => e.active || e.id === animal?.establishment_id);
  const today = new Date().toISOString().slice(0, 10);

  return (
    <form ref={formRef} action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Identificación</CardTitle>
            <CardDescription>Los campos marcados con * son obligatorios. Caravana y microchip no pueden repetirse dentro de la organización.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField label="Especie *" htmlFor="species_id" error={fieldErrors.species_id}>
            <NativeSelect id="species_id" name="species_id" required defaultValue={animal?.species_id ?? defaults?.species_id ?? ""} onChange={() => void checkDuplicates()}>
              <option value="" disabled>
                Elegí una especie
              </option>
              {activeSpecies.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Nombre" htmlFor="name" error={fieldErrors.name} hint="Opcional en bovinos u ovinos de rodeo.">
            <Input id="name" name="name" defaultValue={animal?.name ?? ""} maxLength={120} onBlur={() => void checkDuplicates()} />
          </FormField>
          <FormField
            label="Identificador interno"
            htmlFor="code"
            error={fieldErrors.code}
            hint={animal ? (canEditCode ? "Solo supervisores y administradores pueden cambiarlo." : "Asignado automáticamente.") : "Dejalo vacío para asignarlo automáticamente (VG-0001…)."}
          >
            <Input id="code" name="code" defaultValue={animal?.code ?? ""} maxLength={40} readOnly={Boolean(animal) && !canEditCode} className="font-mono" />
          </FormField>
          <FormField label="Caravana / tatuaje / identificación" htmlFor="tag_number" error={fieldErrors.tag_number}>
            <Input id="tag_number" name="tag_number" defaultValue={animal?.tag_number ?? defaults?.tag_number ?? ""} maxLength={60} onBlur={() => void checkDuplicates()} />
          </FormField>
          <FormField label="Microchip" htmlFor="microchip" error={fieldErrors.microchip} hint="6 a 23 letras o números.">
            <Input id="microchip" name="microchip" defaultValue={animal?.microchip ?? ""} maxLength={23} inputMode="numeric" className="font-mono" onBlur={() => void checkDuplicates()} />
          </FormField>
          <FormField label="Raza" htmlFor="breed" error={fieldErrors.breed}>
            <Input id="breed" name="breed" defaultValue={animal?.breed ?? ""} maxLength={80} />
          </FormField>
          <FormField label="Sexo" htmlFor="sex" error={fieldErrors.sex}>
            <NativeSelect id="sex" name="sex" defaultValue={animal?.sex ?? "unknown"}>
              {Object.entries(SEX_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Fecha de nacimiento" htmlFor="birth_date" error={fieldErrors.birth_date}>
            <Input id="birth_date" name="birth_date" type="date" max={today} defaultValue={animal?.birth_date ?? ""} />
          </FormField>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="birth_date_estimated" defaultChecked={animal?.birth_date_estimated ?? false} className="size-4 accent-[var(--primary)]" />
            La fecha es estimada (edad aproximada)
          </label>
          <FormField label="Pelaje / color" htmlFor="color" error={fieldErrors.color}>
            <Input id="color" name="color" defaultValue={animal?.color ?? ""} maxLength={80} />
          </FormField>
          <FormField label="Señas particulares" htmlFor="markings" error={fieldErrors.markings} className="sm:col-span-2">
            <Input id="markings" name="markings" defaultValue={animal?.markings ?? ""} maxLength={500} placeholder="Ej.: estrella en la frente, cicatriz en miembro anterior derecho" />
          </FormField>
        </CardContent>
      </Card>

      {dups.length ? (
        <div role="status" className="flex gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <div className="grid gap-1">
            <p className="font-medium">Posibles duplicados</p>
            <ul className="grid gap-0.5">
              {dups.map((d) => (
                <li key={d.id}>
                  <Link href={`/animals/${d.id}`} target="_blank" className="underline underline-offset-2 hover:text-primary">
                    {d.code}
                    {d.name ? ` · ${d.name}` : ""}
                  </Link>{" "}
                  <span className="text-muted-foreground">
                    — {d.reason}
                    {d.archived ? " (dado de baja)" : ""}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Revisalos antes de guardar. Caravana y microchip repetidos no se aceptan.</p>
          </div>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Ubicación y responsables</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField label="Establecimiento" htmlFor="establishment_id" error={fieldErrors.establishment_id}>
            <NativeSelect id="establishment_id" name="establishment_id" defaultValue={animal?.establishment_id ?? defaults?.establishment_id ?? ""} onChange={() => void checkDuplicates()}>
              <option value="">Sin asignar</option>
              {activeEst.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Ubicación dentro del establecimiento" htmlFor="location_detail" error={fieldErrors.location_detail}>
            <Input id="location_detail" name="location_detail" defaultValue={animal?.location_detail ?? ""} maxLength={120} placeholder="Ej.: potrero 4, box 2" />
          </FormField>
          <FormField label="Responsable del equipo" htmlFor="responsible_id" error={fieldErrors.responsible_id}>
            <NativeSelect id="responsible_id" name="responsible_id" defaultValue={animal?.responsible_id ?? ""}>
              <option value="">Sin asignar</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.full_name ?? m.email}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Propietario / tenedor" htmlFor="owner_name" error={fieldErrors.owner_name}>
            <Input id="owner_name" name="owner_name" defaultValue={animal?.owner_name ?? ""} maxLength={120} />
          </FormField>
          <FormField label="Contacto del propietario" htmlFor="owner_contact" error={fieldErrors.owner_contact} hint="Dato personal: solo visible para miembros de la organización.">
            <Input id="owner_contact" name="owner_contact" defaultValue={animal?.owner_contact ?? ""} maxLength={120} />
          </FormField>
          <FormField label="Estado sanitario" htmlFor="health_status" error={fieldErrors.health_status}>
            <NativeSelect id="health_status" name="health_status" defaultValue={animal?.health_status && EDITABLE_STATUSES.includes(animal.health_status) ? animal.health_status : "healthy"}>
              {EDITABLE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {HEALTH_STATUS[s].label}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Observaciones generales" htmlFor="notes" error={fieldErrors.notes} className="sm:col-span-2 lg:col-span-3">
            <Textarea id="notes" name="notes" defaultValue={animal?.notes ?? ""} maxLength={4000} rows={3} />
          </FormField>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-2">
        <SubmitButton pending={pending}>{animal ? "Guardar cambios" : "Registrar animal"}</SubmitButton>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}
