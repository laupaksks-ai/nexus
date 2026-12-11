"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CloudOff, Loader2, Siren } from "lucide-react";
import { toast } from "sonner";
import { AnimalPicker, useAnimalFromUrlOffline } from "@/components/animals/animal-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DictationButton } from "@/components/shared/dictation-button";
import { FormField } from "@/components/shared/form-field";
import { COMMON_SIGNS, detectRedFlags } from "@/lib/clinical";
import { SEVERITY } from "@/lib/labels";
import { addToOutbox } from "@/lib/offline/db";
import { cn } from "@/lib/utils";
import { incidentSchema } from "@/lib/validation/schemas";
import { createIncidentAction } from "@/modules/incidents/actions";
import type { AnimalOption } from "@/modules/inspections/actions";
import type { Severity } from "@/types/domain";

function localDateTime(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export interface IncidentDefaults {
  title?: string;
  description?: string;
  signs?: string[];
  severity?: Severity;
  inspection_id?: string | null;
  ai_analysis_id?: string | null;
  source?: "manual" | "inspection" | "intelligence" | "field";
  suspected_outbreak?: boolean;
  zoonotic_suspicion?: boolean;
}

export function IncidentForm({
  orgId,
  species,
  establishments,
  initialAnimal,
  defaults = {},
}: {
  orgId: string;
  species: { id: string; name: string }[];
  establishments: { id: string; name: string }[];
  initialAnimal: AnimalOption | null;
  defaults?: IncidentDefaults;
}) {
  const router = useRouter();
  const [scope, setScope] = useState<"animal" | "group">(initialAnimal || !defaults.suspected_outbreak ? "animal" : "group");
  const [animal, setAnimal] = useState<AnimalOption | null>(initialAnimal);
  const [establishment, setEstablishment] = useState(initialAnimal?.establishment_id ?? "");
  const [speciesId, setSpeciesId] = useState("");
  useAnimalFromUrlOffline(!initialAnimal, (a) => {
    setAnimal(a);
    if (a.establishment_id) setEstablishment(a.establishment_id);
  });
  const [affected, setAffected] = useState("1");
  const [title, setTitle] = useState(defaults.title ?? "");
  const [description, setDescription] = useState(defaults.description ?? "");
  const [signs, setSigns] = useState<string[]>(defaults.signs ?? []);
  const [severity, setSeverity] = useState<Severity>(defaults.severity ?? "moderate");
  const [occurredAt, setOccurredAt] = useState(() => localDateTime());
  const [outbreak, setOutbreak] = useState(Boolean(defaults.suspected_outbreak));
  const [zoonotic, setZoonotic] = useState(Boolean(defaults.zoonotic_suspicion));
  const [vetNotified, setVetNotified] = useState(false);
  const [vetName, setVetName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const flags = useMemo(() => detectRedFlags(`${title}\n${description}`, signs), [title, description, signs]);

  async function submit() {
    const clientUuid = crypto.randomUUID();
    const payload = {
      title,
      description,
      animal_id: scope === "animal" ? (animal?.id ?? null) : null,
      establishment_id: establishment || null,
      species_id: scope === "animal" ? (animal?.species_id ?? null) : speciesId || null,
      affected_count: scope === "animal" ? 1 : affected,
      signs,
      severity,
      suspected_outbreak: outbreak,
      zoonotic_suspicion: zoonotic,
      vet_notified: vetNotified,
      vet_name: vetName,
      occurred_at: new Date(occurredAt).toISOString(),
      inspection_id: defaults.inspection_id ?? null,
      ai_analysis_id: defaults.ai_analysis_id ?? null,
      source: defaults.source ?? "manual",
      client_uuid: clientUuid,
    };
    const parsed = incidentSchema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[i.path.join(".")] ??= i.message;
      setErrors(errs);
      toast.error("Revisá los datos marcados.");
      return;
    }
    if (scope === "animal" && !animal) {
      setErrors({ animal_id: "Elegí el animal o cambiá a “Varios animales / grupo”." });
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const offline = async () => {
        await addToOutbox({ client_uuid: clientUuid, org_id: orgId, type: "incident", payload: { ...payload, source: defaults.source ?? "field" }, label: `Caso: ${title}` });
        toast.success("Caso guardado en el dispositivo. Se enviará al recuperar la conexión.", { icon: <CloudOff className="size-4" /> });
        router.push("/field#pendientes");
      };
      if (!navigator.onLine) return await offline();
      const fd = new FormData();
      for (const [k, v] of Object.entries(payload)) {
        if (v === null || v === undefined) continue;
        if (Array.isArray(v)) v.forEach((x) => fd.append(k, String(x)));
        else if (typeof v === "boolean") {
          if (v) fd.set(k, "on");
        } else fd.set(k, String(v));
      }
      let res: Awaited<ReturnType<typeof createIncidentAction>> | null = null;
      try {
        res = await createIncidentAction(fd);
      } catch {
        res = null;
      }
      if (!res) return await offline();
      if (!res.ok) {
        toast.error(res.error);
        if (res.fieldErrors) setErrors(Object.fromEntries(Object.entries(res.fieldErrors).map(([k, v]) => [k, v[0]])));
        return;
      }
      toast.success(res.message ?? "Caso registrado.");
      router.push(`/incidents/${res.data.id}`);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      {flags.length || severity === "critical" ? (
        <div role="alert" className="grid gap-1 rounded-xl border border-destructive/50 bg-destructive/10 p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold text-destructive">
            <Siren className="size-4" /> Priorizá la atención veterinaria presencial
          </p>
          {flags.map((f) => (
            <p key={f.key}>
              <span className="font-medium">{f.label}:</span> {f.reason}
            </p>
          ))}
          <p className="text-xs text-muted-foreground">Contactá al profesional ahora. Este registro puede completarse después.</p>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>¿Qué pasó?</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <FormField label="Título breve *" htmlFor="inc-title" error={errors.title}>
            <Input id="inc-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Ej.: Cojera en miembro posterior izquierdo" />
          </FormField>
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="inc-desc" className="text-sm font-medium">
                Descripción
              </label>
              <DictationButton onText={(t) => setDescription((d) => (d ? `${d} ${t}` : t))} />
            </div>
            <Textarea id="inc-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={6000} rows={4} placeholder="Signos observados, desde cuándo, cuántos animales, cambios en el manejo o la alimentación…" />
          </div>
          <div className="grid gap-2">
            <span className="text-sm font-medium">Signos</span>
            <div className="flex flex-wrap gap-1.5">
              {[...new Set([...COMMON_SIGNS, ...signs])].map((s) => {
                const on = signs.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSigns((l) => (on ? l.filter((x) => x !== s) : [...l, s]))}
                    className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-warning bg-warning/15 text-warning" : "border-border text-muted-foreground hover:text-foreground")}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Fecha y hora" htmlFor="inc-at" error={errors.occurred_at}>
              <Input id="inc-at" type="datetime-local" value={occurredAt} max={localDateTime()} onChange={(e) => setOccurredAt(e.target.value)} />
            </FormField>
            <FormField label="Severidad percibida" htmlFor="inc-sev" error={errors.severity} hint="Es una valoración operativa, no un diagnóstico.">
              <NativeSelect id="inc-sev" value={severity} onChange={(e) => setSeverity(e.target.value as Severity)}>
                {(Object.keys(SEVERITY) as Severity[]).map((s) => (
                  <option key={s} value={s}>
                    {SEVERITY[s].label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>¿A quién afecta?</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-muted/50 p-1">
            {(
              [
                ["animal", "Un animal"],
                ["group", "Varios animales / grupo"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={scope === k} onClick={() => setScope(k)} className={cn("rounded-lg px-2 py-2 text-sm", scope === k ? "bg-card font-medium shadow" : "text-muted-foreground")}>
                {l}
              </button>
            ))}
          </div>
          {scope === "animal" ? (
            <AnimalPicker
              value={animal}
              onChange={(a) => {
                setAnimal(a);
                if (a?.establishment_id) setEstablishment(a.establishment_id);
              }}
              error={errors.animal_id}
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Establecimiento" htmlFor="inc-est" error={errors.establishment_id}>
                <NativeSelect id="inc-est" value={establishment} onChange={(e) => setEstablishment(e.target.value)}>
                  <option value="">Sin establecimiento</option>
                  {establishments.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label="Especie" htmlFor="inc-sp" error={errors.species_id}>
                <NativeSelect id="inc-sp" value={speciesId} onChange={(e) => setSpeciesId(e.target.value)}>
                  <option value="">Varias</option>
                  {species.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label="Animales afectados" htmlFor="inc-aff" error={errors.affected_count}>
                <Input id="inc-aff" inputMode="numeric" value={affected} onChange={(e) => setAffected(e.target.value.replace(/\D/g, ""))} />
              </FormField>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Notificación y vigilancia</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={outbreak} onChange={(e) => setOutbreak(e.target.checked)} className="mt-0.5 size-4 accent-[var(--destructive)]" />
            <span>
              <span className="font-medium">Sospecha de brote</span>
              <span className="block text-xs text-muted-foreground">Varios animales con signos similares en poco tiempo. Genera una alerta crítica para el equipo.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={zoonotic} onChange={(e) => setZoonotic(e.target.checked)} className="mt-0.5 size-4 accent-[var(--warning)]" />
            <span>
              <span className="font-medium">Posible riesgo para personas (zoonosis)</span>
              <span className="block text-xs text-muted-foreground">Extremá las medidas de protección y evitá el contacto directo.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={vetNotified} onChange={(e) => setVetNotified(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
            <span className="font-medium">Ya se notificó a un profesional veterinario</span>
          </label>
          {vetNotified ? (
            <FormField label="Profesional notificado" htmlFor="inc-vet" error={errors.vet_name}>
              <Input id="inc-vet" value={vetName} onChange={(e) => setVetName(e.target.value)} maxLength={160} placeholder="Nombre y matrícula" />
            </FormField>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex gap-2">
        <Button type="button" onClick={() => void submit()} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          Registrar caso
        </Button>
        <Button type="button" variant="outline" onClick={() => router.back()}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}
