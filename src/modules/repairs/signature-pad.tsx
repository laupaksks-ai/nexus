"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Eraser, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useServerAction } from "@/hooks/use-server-action";
import { saveSignatureAction } from "./actions";

/** Firma del cliente sobre las condiciones de recepción, dibujada con el dedo o el mouse. */
export function SignaturePad({ orderId, terms, signed }: { orderId: string; terms: string | null; signed: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  const { run, pending } = useServerAction(saveSignatureAction);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(() => {
      const c = canvas.current;
      if (!c) return;
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = c.getBoundingClientRect();
      c.width = Math.round(width * ratio);
      c.height = Math.round(height * ratio);
      const g = c.getContext("2d")!;
      g.scale(ratio, ratio);
      g.lineWidth = 2.2;
      g.lineCap = "round";
      g.lineJoin = "round";
      g.strokeStyle = "#111";
      g.fillStyle = "#fff";
      g.fillRect(0, 0, width, height);
      setDirty(false);
    });
    return () => cancelAnimationFrame(id);
  }, [open]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const clear = () => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    const { width, height } = c.getBoundingClientRect();
    g.fillRect(0, 0, width, height);
    setDirty(false);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <PenLine /> {signed ? "Volver a firmar" : "Firma del cliente"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Firma de conformidad</DialogTitle>
          <DialogDescription>El cliente firma que acepta las condiciones de recepción.</DialogDescription>
        </DialogHeader>
        {terms ? <p className="max-h-32 overflow-auto whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">{terms}</p> : null}
        <canvas
          ref={canvas}
          aria-label="Área de firma"
          className="h-48 w-full touch-none rounded-lg border border-border bg-white"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawing.current = true;
            const g = e.currentTarget.getContext("2d")!;
            const [x, y] = point(e);
            g.beginPath();
            g.moveTo(x, y);
          }}
          onPointerMove={(e) => {
            if (!drawing.current) return;
            const g = e.currentTarget.getContext("2d")!;
            const [x, y] = point(e);
            g.lineTo(x, y);
            g.stroke();
            setDirty(true);
          }}
          onPointerUp={() => {
            drawing.current = false;
          }}
        />
        <div className="flex justify-between gap-2">
          <Button type="button" variant="ghost" onClick={clear}>
            <Eraser /> Borrar
          </Button>
          <Button
            type="button"
            disabled={!dirty || pending}
            onClick={async () => {
              const data = canvas.current?.toDataURL("image/png");
              if (!data) return;
              const r = await run(orderId, data);
              if (r.ok) {
                setOpen(false);
                router.refresh();
              }
            }}
          >
            Guardar firma
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
