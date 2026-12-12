"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { BrainCircuit, ImagePlus, Loader2, Siren, WifiOff, X } from "lucide-react";
import { toast } from "sonner";
import { AnimalPicker } from "@/components/animals/animal-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { DictationButton } from "@/components/shared/dictation-button";
import { useOnline } from "@/components/pwa/connectivity";
import { detectRedFlags } from "@/lib/clinical";
import { blobToBase64, resizeImage } from "@/lib/image-client";
import { AiDisclaimer, AnalysisView, type AnalysisData } from "@/modules/intelligence/analysis-view";
import type { AnimalOption } from "@/modules/inspections/actions";

interface Photo {
  id: string;
  url: string;
  blob: Blob;
}

export function IntelligenceConsole({ configured, initialAnimal, initialText, canCreateIncident }: { configured: boolean; initialAnimal: AnimalOption | null; initialText: string; canCreateIncident: boolean }) {
  const online = useOnline();
  const [animal, setAnimal] = useState<AnimalOption | null>(initialAnimal);
  const [text, setText] = useState(initialText);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; data: AnalysisData; remaining: number | null } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const flags = useMemo(() => detectRedFlags(text, [], null), [text]);

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    const room = 3 - photos.length;
    const next: Photo[] = [];
    for (const f of Array.from(files).slice(0, room)) {
      if (!f.type.startsWith("image/")) continue;
      try {
        const blob = await resizeImage(f, 1280, 0.8);
        next.push({ id: crypto.randomUUID(), url: URL.createObjectURL(blob), blob });
      } catch {
        toast.error(`No se pudo procesar ${f.name}.`);
      }
    }
    setPhotos((p) => [...p, ...next]);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function analyze() {
    setError(null);
    if (text.trim().length < 10) return setError("Describí lo observado (mínimo 10 caracteres).");
    setBusy(true);
    try {
      const images = await Promise.all(photos.map(async (p) => ({ media_type: "image/jpeg" as const, data: await blobToBase64(p.blob) })));
      const res = await fetch("/api/intelligence/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, animal_id: animal?.id ?? null, images }),
      });
      const body = await res.json().catch(() => ({ error: "Respuesta inválida del servidor." }));
      if (!res.ok) throw new Error(body.error ?? "No se pudo completar el análisis.");
      setResult({ id: body.id, data: { ...body.result, pharma_removed: body.pharma_removed }, remaining: body.remaining });
      requestAnimationFrame(() => document.getElementById("vg-result")?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar el análisis.");
    } finally {
      setBusy(false);
    }
  }

  const severe = flags.length > 0;
  const incidentHref = `/incidents/new?severity=critical${animal ? `&animal=${animal.id}` : ""}`;

  return (
    <div className="grid gap-4">
      {!online ? (
        <div role="status" className="flex items-start gap-3 rounded-xl border border-amber-400/40 bg-amber-400/5 p-4 text-sm">
          <WifiOff className="mt-0.5 size-4 shrink-0 text-amber-300" />
          <div>
            <p className="font-medium">VETGUARD Intelligence no está disponible sin conexión.</p>
            <p className="text-muted-foreground">
              El análisis con IA requiere internet. Podés registrar la observación o el caso ahora: se guardan en el dispositivo y se sincronizan al recuperar la conexión. La
              detección de signos de alarma sigue funcionando.
            </p>
          </div>
        </div>
      ) : !configured ? (
        <div role="status" className="rounded-xl border border-border bg-card p-4 text-sm">
          <p className="font-medium">VETGUARD Intelligence no está configurado en este servidor.</p>
          <p className="text-muted-foreground">Un administrador debe definir la variable ANTHROPIC_API_KEY (o GEMINI_API_KEY para probar gratis; ver README). El resto de la plataforma funciona normalmente.</p>
        </div>
      ) : null}

      <Card>
        <CardContent className="grid gap-4 pt-6">
          <div>
            <p className="mb-1.5 text-sm font-medium">Animal (opcional)</p>
            <AnimalPicker value={animal} onChange={setAnimal} />
            <p className="mt-1 text-xs text-muted-foreground">Si lo vinculás, el análisis considera especie, edad e historial registrado.</p>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="ai-text" className="text-sm font-medium">
                ¿Qué observás?
              </label>
              <DictationButton onText={(t) => setText((d) => (d ? `${d} ${t}` : t))} />
            </div>
            <Textarea
              id="ai-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={6}
              maxLength={6000}
              placeholder="Ej.: Ternera de 3 meses con tos desde hace 2 días, respiración agitada, come menos. Hay otros dos animales del mismo corral con secreción nasal."
            />
            <p className="mt-1 text-xs text-muted-foreground">Incluí especie, edad, desde cuándo, cuántos animales, cambios de manejo o alimentación. {text.length}/6000</p>
          </div>

          {severe ? (
            <div role="alert" className="rounded-xl border border-destructive/50 bg-destructive/10 p-4 text-sm">
              <p className="flex items-center gap-2 font-semibold text-destructive">
                <Siren className="size-4" /> Signos de alarma: priorizá la atención veterinaria
              </p>
              <ul className="mt-1 list-disc pl-5">
                {flags.map((f) => (
                  <li key={f.key}>
                    {f.label}: {f.reason}
                  </li>
                ))}
              </ul>
              {flags.some((f) => f.zoonotic) ? <p className="mt-2 font-medium">Posible riesgo para personas: evitá el contacto directo sin protección.</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {canCreateIncident ? (
                  <Button asChild size="sm" variant="destructive">
                    <Link href={incidentHref}>Registrar caso urgente</Link>
                  </Button>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Contactá ahora al profesional veterinario. No demores la consulta por el análisis: podés completarlo después.</p>
            </div>
          ) : null}

          <div>
            <p className="mb-1.5 text-sm font-medium">Imágenes (hasta 3)</p>
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => (
                <div key={p.id} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="Imagen adjunta" className="size-20 rounded-lg border border-border object-cover" />
                  <button
                    type="button"
                    aria-label="Quitar imagen"
                    onClick={() => {
                      URL.revokeObjectURL(p.url);
                      setPhotos((x) => x.filter((y) => y.id !== p.id));
                    }}
                    className="absolute -right-1.5 -top-1.5 rounded-full border border-border bg-background p-0.5"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
              {photos.length < 3 ? (
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex size-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-xs text-muted-foreground hover:border-primary/50 hover:text-primary"
                >
                  <ImagePlus className="size-5" /> Agregar
                </button>
              ) : null}
              <input ref={fileInput} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void addPhotos(e.target.files)} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Las imágenes se reducen en el dispositivo y se envían solo para este análisis; no se guardan.</p>
          </div>

          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void analyze()} disabled={busy || !online || !configured} variant={severe ? "outline" : "default"}>
              {busy ? <Loader2 className="animate-spin" /> : <BrainCircuit />} {busy ? "Analizando…" : "Analizar con VETGUARD Intelligence"}
            </Button>
            {busy ? <span className="text-xs text-muted-foreground">Puede demorar hasta un minuto.</span> : null}
          </div>
          <AiDisclaimer />
        </CardContent>
      </Card>

      {result ? (
        <section id="vg-result" aria-label="Resultado del análisis" className="grid gap-3 scroll-mt-20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Resultado</h2>
            <div className="flex flex-wrap gap-2">
              {canCreateIncident ? (
                <Button asChild>
                  <Link href={`/incidents/new?analysis=${result.id}${animal ? `&animal=${animal.id}` : ""}`}>Registrar caso con este análisis</Link>
                </Button>
              ) : null}
              <Button asChild variant="outline">
                <Link href={`/intelligence/${result.id}`}>Ver informe</Link>
              </Button>
            </div>
          </div>
          <AnalysisView data={result.data} />
          {result.remaining != null ? <p className="text-xs text-muted-foreground">Análisis disponibles hoy para la organización: {result.remaining}.</p> : null}
        </section>
      ) : null}
    </div>
  );
}
