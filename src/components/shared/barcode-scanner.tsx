"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useClientValue } from "@/hooks/use-local-storage";

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike;

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];

function getDetector(): BarcodeDetectorCtor | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector ?? null) as BarcodeDetectorCtor | null;
}

/**
 * Lectura de códigos con la cámara del celular o tablet (API nativa
 * BarcodeDetector). Si el navegador no la soporta, el botón no se muestra y se
 * usa el lector USB o el tipeo, que funcionan siempre.
 */
export function BarcodeScannerButton({ onDetected, label = "Escanear" }: { onDetected: (code: string) => void; label?: string }) {
  const supported = useClientValue(() => getDetector() !== null && !!navigator.mediaDevices?.getUserMedia, false);
  const [open, setOpen] = useState(false);
  if (!supported) return null;
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} aria-label="Escanear con la cámara">
        <Camera /> <span className="hidden sm:inline">{label}</span>
      </Button>
      {open ? (
        <ScannerDialog
          onClose={() => setOpen(false)}
          onDetected={(c) => {
            setOpen(false);
            onDetected(c);
          }}
        />
      ) : null}
    </>
  );
}

function ScannerDialog({ onClose, onDetected }: { onClose: () => void; onDetected: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const onDetectedRef = useRef(onDetected);
  useEffect(() => {
    onDetectedRef.current = onDetected;
  });

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const Detector = getDetector();
    if (!Detector) return;
    const detector = new Detector({ formats: FORMATS });

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        const video = videoRef.current;
        if (!video || stopped) return;
        video.srcObject = stream;
        await video.play();
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video);
            const code = codes.find((c) => c.rawValue)?.rawValue;
            if (code) {
              navigator.vibrate?.(60);
              onDetectedRef.current(code);
              return;
            }
          } catch {
            // cuadro no listo todavía
          }
          raf = window.setTimeout(() => void tick(), 180) as unknown as number;
        };
        void tick();
      } catch {
        setError("No se pudo acceder a la cámara. Revisá los permisos del navegador.");
      }
    })();

    return () => {
      stopped = true;
      clearTimeout(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Escanear código</DialogTitle>
          <DialogDescription>Apuntá la cámara al código de barras del producto.</DialogDescription>
        </DialogHeader>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : (
          <div className="relative overflow-hidden rounded-xl bg-black">
            <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline />
            <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-primary/80 shadow-[0_0_12px_var(--primary)]" />
          </div>
        )}
        <Button variant="outline" onClick={onClose}>
          <X /> Cancelar
        </Button>
      </DialogContent>
    </Dialog>
  );
}
