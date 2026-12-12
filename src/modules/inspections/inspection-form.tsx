"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocalStorage } from "@/hooks/use-local-storage";
import { useMemo, useState } from "react";
import { Camera, CheckCircle2, CloudOff, Loader2, LocateFixed, Settings2, Siren, X } from "lucide-react";
import { toast } from "sonner";
import { AnimalPicker, useAnimalFromUrlOffline } from "@/components/animals/animal-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DictationButton } from "@/components/shared/dictation-button";
import { FormField } from "@/components/shared/form-field";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BIOSECURITY_CHECKLIST, checklistScore, type ChecklistValue } from "@/lib/biosecurity";
import { COMMON_SIGNS, detectRedFlags } from "@/lib/clinical";
import { resizeImage } from "@/lib/image-client";
import { BEHAVIOR, FEEDING, GENERAL_STATE } from "@/lib/labels";
import { addToOutbox } from "@/lib/offline/db";
import { cn } from "@/lib/utils";
import { inspectionSchema } from "@/lib/validation/schemas";
import { createInspectionAction, type AnimalOption } from "@/modules/inspections/actions";

type Kind = "individual" | "group" | "biosecurity";
type Section = "clinical" | "signs" | "actions" | "photos" | "location";
const SECTION_LABELS: Record<Section, string> = {
  clinical: "Parámetros clínicos",
  signs: "Signos y lesiones",
  actions: "Acciones y seguimiento",
  photos: "Fotos",
  location: "Ubicación GPS",
};
const PREFS_KEY = "vetguard:inspection-sections";

function localDateTime(d = new Date()) {
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 16);
}

function Chips<T extends string>({ value, options, onChange, name }: { value: T | ""; options: Record<string, string>; onChange: (v: T | "") => void; name: string }) {
  return (
    <div role="radiogroup" aria-label={name} className="flex flex-wrap gap-1.5">
      {Object.entries(options).map(([k, label]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(value === k ? "" : (k as T))}
          className={cn(
            "rounded-full border px-3 py-1.5 text-sm transition-colors",
            value === k ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function InspectionForm({
  orgId,
  species,
  establishments,
  initialAnimal,
  initialEstablishment,
  sessionId,
  initialKind = "individual",
}: {
  orgId: string;
  species: { id: string; name: string }[];
  establishments: { id: string; name: string }[];
  initialAnimal: AnimalOption | null;
  initialEstablishment: string | null;
  sessionId: string | null;
  initialKind?: Kind;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [animal, setAnimal] = useState<AnimalOption | null>(initialAnimal);
  const [establishment, setEstablishment] = useState(initialEstablishment ?? initialAnimal?.establishment_id ?? "");
  const [performedAt, setPerformedAt] = useState(() => localDateTime());
  const [groupLabel, setGroupLabel] = useState("");
  useAnimalFromUrlOffline(!initialAnimal && initialKind === "individual", (a) => {
    setAnimal(a);
    if (a.establishment_id) setEstablishment(a.establishment_id);
  });
  const [groupSize, setGroupSize] = useState("");
  const [speciesId, setSpeciesId] = useState("");
  const [bcs, setBcs] = useState<number | null>(null);
  const [temp, setTemp] = useState("");
  const [behavior, setBehavior] = useState<string>("");
  const [feeding, setFeeding] = useState<string>("");
  const [state, setState] = useState<string>("");
  const [signs, setSigns] = useState<string[]>([]);
  const [customSign, setCustomSign] = useState("");
  const [lesions, setLesions] = useState("");
  const [observations, setObservations] = useState("");
  const [actions, setActions] = useState("");
  const [followUp, setFollowUp] = useState(false);
  const [followUpDate, setFollowUpDate] = useState("");
  const [checklist, setChecklist] = useState<Record<string, ChecklistValue>>({});
  const [coords, setCoords] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [photos, setPhotos] = useState<{ id: string; blob: Blob; url: string; name: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<{ id: string | null; offline: boolean; count: number } | null>(null);
  const [sectionsRaw, setSectionsRaw] = useLocalStorage(PREFS_KEY);
  const sections = useMemo<Record<Section, boolean>>(() => {
    const base: Record<Section, boolean> = { clinical: true, signs: true, actions: true, photos: true, location: true };
    try {
      return sectionsRaw ? { ...base, ...(JSON.parse(sectionsRaw) as Partial<Record<Section, boolean>>) } : base;
    } catch {
      return base;
    }
  }, [sectionsRaw]);
  const toggleSection = (s: Section) => setSectionsRaw(JSON.stringify({ ...sections, [s]: !sections[s] }));

  const tempNum = temp ? Number(temp.replace(",", ".")) : null;
  const redFlags = useMemo(() => detectRedFlags(`${observations}\n${lesions}`, signs, tempNum), [observations, lesions, signs, tempNum]);
  const severe = redFlags.length > 0 || state === "critical";
  const score = kind === "biosecurity" ? checklistScore(checklist) : null;

  function locate() {
    if (!navigator.geolocation) return toast.error("Este dispositivo no permite obtener la ubicación.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoords({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)), acc: Math.round(p.coords.accuracy) });
        setLocating(false);
      },
      () => {
        setLocating(false);
        toast.error("No se pudo obtener la ubicación.");
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    const added: typeof photos = [];
    for (const f of Array.from(files).slice(0, 8 - photos.length)) {
      if (!f.type.startsWith("image/")) continue;
      const blob = await resizeImage(f);
      added.push({ id: crypto.randomUUID(), blob, url: URL.createObjectURL(blob), name: f.name.replace(/\.\w+$/, ".jpg") });
    }
    setPhotos((p) => [...p, ...added]);
  }

  function resetForNext() {
    setAnimal(null);
    setBcs(null);
    setTemp("");
    setBehavior("");
    setFeeding("");
    setState("");
    setSigns([]);
    setLesions("");
    setObservations("");
    setActions("");
    setFollowUp(false);
    setFollowUpDate("");
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setPerformedAt(localDateTime());
    setErrors({});
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function uploadPhotos(inspectionId: string) {
    let failed = 0;
    for (const p of photos) {
      const fd = new FormData();
      fd.set("file", new File([p.blob], p.name, { type: p.blob.type }));
      fd.set("entity_type", "inspection");
      fd.set("entity_id", inspectionId);
      fd.set("client_uuid", p.id);
      const res = await fetch("/api/attachments", { method: "POST", body: fd }).catch(() => null);
      if (!res?.ok) failed++;
    }
    return failed;
  }

  async function submit(next: boolean) {
    const clientUuid = crypto.randomUUID();
    const payload = {
      kind,
      performed_at: new Date(performedAt).toISOString(),
      establishment_id: establishment || null,
      animal_id: kind === "individual" ? (animal?.id ?? null) : null,
      group_label: kind === "group" ? groupLabel : kind === "biosecurity" ? groupLabel || null : null,
      group_size: kind === "group" ? groupSize : null,
      species_id: kind === "individual" ? (animal?.species_id ?? null) : speciesId || null,
      body_condition: bcs,
      temperature_c: temp || null,
      behavior: behavior || null,
      feeding: feeding || null,
      general_state: state || null,
      lesions,
      clinical_signs: signs,
      observations,
      actions_taken: actions,
      follow_up_required: followUp,
      follow_up_date: followUp ? followUpDate || null : null,
      checklist: kind === "biosecurity" ? checklist : {},
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      session_id: sessionId,
      client_uuid: clientUuid,
    };
    const parsed = inspectionSchema.safeParse(payload);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const i of parsed.error.issues) errs[i.path.join(".")] ??= i.message;
      setErrors(errs);
      toast.error("Revisá los datos marcados.");
      return;
    }
    setErrors({});
    setSaving(true);
    const label = `Inspección ${kind === "individual" ? (animal?.name ?? animal?.code ?? "") : kind === "group" ? groupLabel : "de bioseguridad"}`.trim();

    const saveOffline = async () => {
      await addToOutbox(
        { client_uuid: clientUuid, org_id: orgId, type: "inspection", payload, label },
        photos.map((p) => ({ blob: p.blob, name: p.name, type: p.blob.type })),
      );
      toast.success("Guardada en el dispositivo. Se enviará al recuperar la conexión.", { icon: <CloudOff className="size-4" /> });
      return { id: null, offline: true };
    };

    try {
      let result: { id: string | null; offline: boolean };
      if (!navigator.onLine) {
        result = await saveOffline();
      } else {
        let res: Awaited<ReturnType<typeof createInspectionAction>> | null = null;
        try {
          res = await createInspectionAction(payload);
        } catch {
          res = null; // la conexión se cayó durante el envío
        }
        if (!res) result = await saveOffline();
        else if (!res.ok) {
          toast.error(res.error);
          if (res.fieldErrors) setErrors(Object.fromEntries(Object.entries(res.fieldErrors).map(([k, v]) => [k, v[0]])));
          return;
        } else {
          const failed = photos.length ? await uploadPhotos(res.data.id) : 0;
          if (failed) toast.warning(`${failed} foto(s) no se pudieron subir. Podés adjuntarlas desde la inspección.`);
          toast.success("Inspección registrada.");
          result = { id: res.data.id, offline: false };
        }
      }
      setSaved((s) => ({ ...result, count: (s?.count ?? 0) + 1 }));
      if (next) {
        resetForNext();
      } else if (result.offline) {
        router.push("/field#pendientes");
      } else if (result.id && !severe) {
        router.push(`/inspections/${result.id}`);
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  }

  const activeEst = establishments;

  return (
    <div className="grid gap-4 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0">
      {saved && sessionId ? (
        <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-sm">
          <CheckCircle2 className="size-4 text-primary" />
          Jornada en curso: {saved.count} inspección(es) cargada(s) en esta sesión.
          <Link href={`/inspections?session=${sessionId}`} className="ml-auto text-primary underline-offset-2 hover:underline">
            Ver jornada
          </Link>
        </div>
      ) : null}

      {severe ? (
        <div role="alert" className="grid gap-2 rounded-xl border border-destructive/50 bg-destructive/10 p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold text-destructive">
            <Siren className="size-4" /> Priorizá la evaluación veterinaria presencial
          </p>
          <ul className="list-disc pl-5">
            {redFlags.map((f) => (
              <li key={f.key}>
                <span className="font-medium">{f.label}:</span> {f.reason}
              </li>
            ))}
            {state === "critical" && !redFlags.length ? <li>Estado general crítico registrado.</li> : null}
          </ul>
          <p className="text-xs text-muted-foreground">No demores la atención por completar este formulario: podés guardar lo mínimo y completar después.</p>
        </div>
      ) : null}

      {saved?.id && severe ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3 text-sm">
          Inspección guardada.
          <Button asChild size="sm" variant="destructive">
            <Link href={`/incidents/new?inspection=${saved.id}${animal ? `&animal=${animal.id}` : ""}&severity=high`}>Registrar caso urgente</Link>
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href={`/inspections/${saved.id}`}>Ver inspección</Link>
          </Button>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Datos de la inspección</CardTitle>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm">
                <Settings2 /> Personalizar
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Secciones visibles</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {(Object.keys(SECTION_LABELS) as Section[]).map((s) => (
                <DropdownMenuCheckboxItem key={s} checked={sections[s]} onCheckedChange={() => toggleSection(s)} onSelect={(e) => e.preventDefault()}>
                  {SECTION_LABELS[s]}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div role="tablist" aria-label="Tipo de inspección" className="grid grid-cols-3 gap-1 rounded-xl bg-muted/50 p-1">
            {(
              [
                ["individual", "Individual"],
                ["group", "Grupo / lote"],
                ["biosecurity", "Bioseguridad"],
              ] as [Kind, string][]
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => setKind(k)}
                className={cn("rounded-lg px-2 py-2 text-sm transition-colors", kind === k ? "bg-card font-medium text-foreground shadow" : "text-muted-foreground")}
              >
                {l}
              </button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Establecimiento" htmlFor="insp-est" error={errors.establishment_id}>
              <NativeSelect id="insp-est" value={establishment} onChange={(e) => setEstablishment(e.target.value)}>
                <option value="">Sin establecimiento / vía pública</option>
                {activeEst.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <FormField label="Fecha y hora" htmlFor="insp-at" error={errors.performed_at}>
              <Input id="insp-at" type="datetime-local" value={performedAt} max={localDateTime()} onChange={(e) => setPerformedAt(e.target.value)} />
            </FormField>
          </div>

          {kind === "individual" ? (
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Animal *</span>
              <AnimalPicker value={animal} onChange={(a) => {
                setAnimal(a);
                if (a?.establishment_id && !establishment) setEstablishment(a.establishment_id);
              }} establishment={establishment || null} error={errors.animal_id} />
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label={kind === "group" ? "Grupo / lote / sector *" : "Sector inspeccionado"} htmlFor="insp-group" error={errors.animal_id ?? errors.group_label} className="sm:col-span-1">
                <Input id="insp-group" value={groupLabel} onChange={(e) => setGroupLabel(e.target.value)} maxLength={120} placeholder={kind === "group" ? "Ej.: Lote 3 — terneros" : "Ej.: Galpón de ordeñe"} />
              </FormField>
              {kind === "group" ? (
                <FormField label="Cantidad de animales" htmlFor="insp-size" error={errors.group_size}>
                  <Input id="insp-size" inputMode="numeric" value={groupSize} onChange={(e) => setGroupSize(e.target.value.replace(/\D/g, ""))} />
                </FormField>
              ) : null}
              <FormField label="Especie" htmlFor="insp-species" error={errors.species_id}>
                <NativeSelect id="insp-species" value={speciesId} onChange={(e) => setSpeciesId(e.target.value)}>
                  <option value="">Varias / no aplica</option>
                  {species.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
            </div>
          )}
        </CardContent>
      </Card>

      {kind === "biosecurity" ? (
        <Card>
          <CardHeader>
            <CardTitle>Lista de verificación de bioseguridad</CardTitle>
            {score?.pct != null ? <Badge variant={score.pct >= 80 ? "success" : score.pct >= 50 ? "warning" : "destructive"}>{score.pct}% de cumplimiento</Badge> : null}
          </CardHeader>
          <CardContent className="grid gap-5">
            {BIOSECURITY_CHECKLIST.map((sec) => (
              <fieldset key={sec.key} className="grid gap-2">
                <legend className="mb-1 text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">{sec.title}</legend>
                {sec.items.map((it) => (
                  <div key={it.key} className="flex flex-col gap-2 rounded-lg border border-border/70 p-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="text-sm">{it.label}</span>
                    <div className="flex shrink-0 gap-1" role="radiogroup" aria-label={it.label}>
                      {(
                        [
                          ["ok", "Cumple"],
                          ["fail", "No cumple"],
                          ["na", "N/A"],
                        ] as [ChecklistValue, string][]
                      ).map(([v, l]) => (
                        <button
                          key={v}
                          type="button"
                          role="radio"
                          aria-checked={checklist[it.key] === v}
                          onClick={() => setChecklist((c) => ({ ...c, [it.key]: v }))}
                          className={cn(
                            "rounded-md border px-2.5 py-1 text-xs",
                            checklist[it.key] === v
                              ? v === "ok"
                                ? "border-success bg-success/15 text-success"
                                : v === "fail"
                                  ? "border-destructive bg-destructive/15 text-destructive"
                                  : "border-border bg-muted text-foreground"
                              : "border-border text-muted-foreground",
                          )}
                        >
                          {l}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </fieldset>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {sections.clinical && kind !== "biosecurity" ? (
        <Card>
          <CardHeader>
            <CardTitle>Parámetros clínicos</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <span className="text-sm font-medium">Condición corporal (1 = muy delgado · 5 = obeso)</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label="Condición corporal">
                  {[1, 2, 3, 4, 5].map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={bcs === v}
                      onClick={() => setBcs(bcs === v ? null : v)}
                      className={cn("size-11 rounded-lg border text-base font-medium tabular", bcs === v ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}
                    >
                      {v}
                    </button>
                  ))}
                </div>
                {errors.body_condition ? <p className="text-xs text-destructive">{errors.body_condition}</p> : null}
              </div>
              <FormField label="Temperatura (°C)" htmlFor="insp-temp" error={errors.temperature_c}>
                <Input id="insp-temp" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} placeholder="38,5" className="max-w-32" />
              </FormField>
            </div>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Estado general</span>
              <Chips value={state} options={Object.fromEntries(Object.entries(GENERAL_STATE).map(([k, v]) => [k, v.label]))} onChange={setState} name="Estado general" />
            </div>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Comportamiento</span>
              <Chips value={behavior} options={BEHAVIOR} onChange={setBehavior} name="Comportamiento" />
            </div>
            <div className="grid gap-1.5">
              <span className="text-sm font-medium">Alimentación</span>
              <Chips value={feeding} options={FEEDING} onChange={setFeeding} name="Alimentación" />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {sections.signs ? (
        <Card>
          <CardHeader>
            <CardTitle>{kind === "biosecurity" ? "Hallazgos" : "Signos clínicos y lesiones"}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {kind !== "biosecurity" ? (
              <div className="grid gap-2">
                <span className="text-sm font-medium">Signos observados</span>
                <div className="flex flex-wrap gap-1.5">
                  {[...new Set([...COMMON_SIGNS, ...signs])].map((s) => {
                    const on = signs.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setSigns((list) => (on ? list.filter((x) => x !== s) : [...list, s]))}
                        className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-warning bg-warning/15 text-warning" : "border-border text-muted-foreground hover:text-foreground")}
                      >
                        {s}
                      </button>
                    );
                  })}
                </div>
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = customSign.trim().toLowerCase();
                    if (v && !signs.includes(v)) setSigns((l) => [...l, v].slice(0, 40));
                    setCustomSign("");
                  }}
                >
                  <Input value={customSign} onChange={(e) => setCustomSign(e.target.value)} maxLength={80} placeholder="Otro signo…" aria-label="Agregar otro signo" />
                  <Button type="submit" variant="outline">
                    Agregar
                  </Button>
                </form>
              </div>
            ) : null}
            {kind !== "biosecurity" ? (
              <FormField label="Lesiones" htmlFor="insp-lesions" error={errors.lesions}>
                <Textarea id="insp-lesions" value={lesions} onChange={(e) => setLesions(e.target.value)} maxLength={2000} rows={2} placeholder="Ubicación, tamaño y aspecto" />
              </FormField>
            ) : null}
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="insp-obs" className="text-sm font-medium">
                  Observaciones
                </label>
                <DictationButton onText={(t) => setObservations((o) => (o ? `${o} ${t}` : t))} />
              </div>
              <Textarea id="insp-obs" value={observations} onChange={(e) => setObservations(e.target.value)} maxLength={4000} rows={4} placeholder="Describí lo observado con tus palabras." />
              {errors.observations ? <p className="text-xs text-destructive">{errors.observations}</p> : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {sections.actions ? (
        <Card>
          <CardHeader>
            <CardTitle>Acciones y seguimiento</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <FormField label="Acciones realizadas" htmlFor="insp-actions" error={errors.actions_taken} hint="Medidas de manejo o bioseguridad tomadas. Los tratamientos se registran solo si fueron indicados por un profesional.">
              <Textarea id="insp-actions" value={actions} onChange={(e) => setActions(e.target.value)} maxLength={2000} rows={2} />
            </FormField>
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={followUp} onChange={(e) => setFollowUp(e.target.checked)} className="size-4 accent-[var(--primary)]" />
                Requiere seguimiento
              </label>
              {followUp ? (
                <FormField label="Fecha de seguimiento" htmlFor="insp-fu" error={errors.follow_up_date} hint="Si la dejás vacía, se agenda a los 3 días.">
                  <Input id="insp-fu" type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
                </FormField>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {sections.photos || sections.location ? (
        <Card>
          <CardContent className="grid gap-4 pt-6">
            {sections.photos ? (
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">Fotos ({photos.length}/8)</span>
                  <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-accent", photos.length >= 8 && "pointer-events-none opacity-50")}>
                    <Camera className="size-4" /> Agregar
                    <input type="file" accept="image/*" capture="environment" multiple className="sr-only" onChange={(e) => {
                      void addPhotos(e.target.files);
                      e.target.value = "";
                    }} />
                  </label>
                </div>
                {photos.length ? (
                  <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                    {photos.map((p) => (
                      <li key={p.id} className="relative aspect-square overflow-hidden rounded-lg border border-border">
                        {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local */}
                        <img src={p.url} alt="" className="size-full object-cover" />
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(p.url);
                            setPhotos((l) => l.filter((x) => x.id !== p.id));
                          }}
                          className="absolute right-1 top-1 rounded-full bg-black/60 p-1 text-white"
                          aria-label="Quitar foto"
                        >
                          <X className="size-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">Se reducen en el dispositivo y se les quitan los metadatos antes de enviarlas.</p>
                )}
              </div>
            ) : null}
            {sections.location ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">
                  <span className="font-medium">Ubicación: </span>
                  {coords ? (
                    <span className="text-muted-foreground">
                      registrada (±{coords.acc} m)
                    </span>
                  ) : (
                    <span className="text-muted-foreground">no registrada</span>
                  )}
                </span>
                <Button type="button" variant="outline" size="sm" onClick={locate} disabled={locating}>
                  {locating ? <Loader2 className="animate-spin" /> : <LocateFixed />}
                  {coords ? "Actualizar" : "Registrar GPS"}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 border-t border-border bg-background/95 p-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0">
        <div className="mx-auto flex max-w-3xl gap-2">
          <Button type="button" className="flex-1 lg:flex-none" disabled={saving} onClick={() => void submit(false)}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            Guardar inspección
          </Button>
          {sessionId ? (
            <Button type="button" variant="secondary" className="flex-1 lg:flex-none" disabled={saving} onClick={() => void submit(true)}>
              Guardar y siguiente
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
