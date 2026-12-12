"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Loader2, ScanText } from "lucide-react";
import { toast } from "sonner";
import { AnimalPicker } from "@/components/animals/animal-picker";
import { useOnline } from "@/components/pwa/connectivity";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useClientValue } from "@/hooks/use-local-storage";
import { blobToBase64, resizeImage } from "@/lib/image-client";
import { findOfflineAnimalByToken } from "@/lib/offline/db";
import type { AnimalOption } from "@/modules/inspections/actions";

interface DetectorLike {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}
type DetectorCtor = new (opts: { formats: string[] }) => DetectorLike;

const TOKEN_RE = /\/q\/([0-9a-f-]{36})(?:[/?#]|$)/i;

export function Scanner({ then, aiAvailable }: { then: "inspection" | "incident" | null; aiAvailable: boolean }) {
  const router = useRouter();
  const online = useOnline();
  // Lector nativo (Chrome/Android) o, si no existe (Safari en iPhone), lector propio con jsQR.
  const hasCamera = useClientValue(() => Boolean(navigator.mediaDevices?.getUserMedia), false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [active, setActive] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [matches, setMatches] = useState<{ id: string; code: string; name: string | null; matched: string }[] | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const goAnimal = useCallback(
    (id: string) => {
      if (then === "inspection") router.push(`/inspections/new?animal=${id}`);
      else if (then === "incident") router.push(`/incidents/new?animal=${id}`);
      else router.push(`/animals/${id}`);
    },
    [router, then],
  );

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setActive(false);
  }, []);

  const handleCode = useCallback(
    async (raw: string) => {
      const m = raw.match(TOKEN_RE);
      if (!m) {
        setMessage(`Se leyó "${raw.slice(0, 60)}", pero no es un código de VETGUARD. Buscalo manualmente abajo.`);
        return;
      }
      stop();
      const token = m[1].toLowerCase();
      if (!navigator.onLine) {
        const a = await findOfflineAnimalByToken(token);
        if (a) return router.push(`/field?animal=${a.id}`);
        setMessage("Sin conexión: este animal no está en los datos descargados para trabajar sin conexión.");
        return;
      }
      // /q/[token] es un route handler (fija la organización activa y redirige): requiere navegación completa.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = `/q/${token}`;
    },
    [router, stop],
  );

  async function start() {
    setMessage(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setActive(true);
    } catch {
      setMessage("No se pudo acceder a la cámara. Revisá los permisos del navegador.");
    }
  }

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let detect: ((video: HTMLVideoElement) => Promise<string | null>) | null = null;
    const nativeCtor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (nativeCtor) {
      const detector = new nativeCtor({ formats: ["qr_code"] });
      detect = async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
    }
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const fallback = async (video: HTMLVideoElement) => {
      if (!ctx || !video.videoWidth) return null;
      const { default: jsQR } = await import("jsqr");
      // Se analiza a resolución reducida: suficiente para un QR y rápido en el teléfono.
      const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      return jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" })?.data ?? null;
    };
    const tick = async () => {
      if (stopped || !videoRef.current) return;
      try {
        const raw = detect ? await detect(videoRef.current).catch(() => fallback(videoRef.current!)) : await fallback(videoRef.current);
        if (raw) {
          await handleCode(raw);
          return;
        }
      } catch {}
      setTimeout(tick, 250);
    };
    void tick();
    return () => {
      stopped = true;
    };
  }, [active, handleCode]);

  useEffect(() => stop, [stop]);

  async function readTag(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setReading(true);
    setMatches(null);
    try {
      const blob = await resizeImage(f, 1280, 0.85);
      const res = await fetch("/api/scan-tag", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: { media_type: "image/jpeg", data: await blobToBase64(blob) } }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "No se pudo leer la imagen.");
      setMatches(body.matches);
      if (!body.candidates.length) toast.info("No se encontró una identificación legible en la foto.");
      else if (!body.matches.length) toast.info(`Se leyó ${body.candidates.map((c: { value: string }) => c.value).join(", ")}, pero no coincide con ningún animal.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo leer la imagen.");
    } finally {
      setReading(false);
      if (photoInput.current) photoInput.current.value = "";
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Código QR de la etiqueta</CardTitle>
            <CardDescription>{hasCamera ? "Apuntá la cámara al código QR del animal." : "Este navegador no permite usar la cámara desde la página: usá la app Cámara del teléfono (abre el enlace) o buscá abajo."}</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="relative aspect-square max-h-[60dvh] overflow-hidden rounded-xl border border-border bg-black/60">
            <video ref={videoRef} playsInline muted className={active ? "h-full w-full object-cover" : "hidden"} />
            {active ? <div className="pointer-events-none absolute inset-[18%] rounded-2xl border-2 border-primary/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" /> : null}
            {!active ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
                <Camera className="size-8" />
                {hasCamera ? "La cámara está apagada." : "Cámara no disponible en este navegador."}
              </div>
            ) : null}
          </div>
          {hasCamera ? (
            active ? (
              <Button variant="outline" onClick={stop}>
                <CameraOff /> Detener cámara
              </Button>
            ) : (
              <Button onClick={() => void start()}>
                <Camera /> Escanear QR
              </Button>
            )
          ) : null}
          {message ? <p className="text-sm text-amber-300">{message}</p> : null}
        </CardContent>
      </Card>

      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Caravana, microchip o nombre</CardTitle>
              <CardDescription>Búsqueda manual{online ? "" : " en los datos descargados (sin conexión)"}.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <AnimalPicker value={null} onChange={(a: AnimalOption | null) => a && goAnimal(a.id)} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Leer la caravana con una foto</CardTitle>
              <CardDescription>
                {aiAvailable && online ? "Sacá una foto nítida de la caravana o de la pantalla del lector de microchip. La lectura usa VETGUARD Intelligence." : "Requiere conexión y VETGUARD Intelligence configurado."}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Button variant="outline" disabled={!aiAvailable || !online || reading} onClick={() => photoInput.current?.click()}>
              {reading ? <Loader2 className="animate-spin" /> : <ScanText />} {reading ? "Leyendo…" : "Fotografiar caravana"}
            </Button>
            <input ref={photoInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => void readTag(e.target.files)} />
            {matches?.length ? (
              <ul className="grid gap-1">
                {matches.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => goAnimal(m.id)} className="w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:border-primary/50">
                      <span className="font-medium">{m.name ?? m.code}</span> <span className="text-xs text-muted-foreground">leído: {m.matched}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
