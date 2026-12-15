"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { resizeImage } from "@/lib/image-client";
import { deleteRepairPhotoAction, uploadRepairPhotoAction } from "./actions";
import { PHOTO_KIND_LABELS, PHOTO_KINDS } from "./schema";

export interface PhotoRow {
  id: string;
  url: string | null;
  kind: (typeof PHOTO_KINDS)[number];
  caption: string | null;
}

export function PhotosPanel({ orderId, photos, editable }: { orderId: string; photos: PhotoRow[]; editable: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<(typeof PHOTO_KINDS)[number]>("intake");
  const [busy, setBusy] = useState(0);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, 10);
    setBusy(list.length);
    let ok = 0;
    for (const file of list) {
      const blob = await resizeImage(file);
      const fd = new FormData();
      fd.set("file", new File([blob], "foto.jpg", { type: blob.type || "image/jpeg" }));
      fd.set("kind", kind);
      const r = await uploadRepairPhotoAction(orderId, fd);
      if (r.ok) ok++;
      else toast.error(r.error);
      setBusy((b) => b - 1);
    }
    if (ok) toast.success(ok === 1 ? "Foto agregada." : `${ok} fotos agregadas.`);
    if (input.current) input.current.value = "";
    router.refresh();
  };

  return (
    <div className="grid gap-3">
      {photos.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin fotos. Sacá fotos del estado del equipo al recibirlo: protegen al negocio ante reclamos.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {photos.map((p) => (
            <li key={p.id} className="group relative overflow-hidden rounded-lg border border-border bg-muted/30">
              {p.url ? (
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- URL firmada y temporal de Storage */}
                  <img src={p.url} alt={p.caption ?? `Foto de ${PHOTO_KIND_LABELS[p.kind].toLowerCase()}`} className="aspect-square w-full object-cover" loading="lazy" />
                </a>
              ) : (
                <div className="flex aspect-square items-center justify-center text-xs text-muted-foreground">No disponible</div>
              )}
              <span className="absolute left-1.5 top-1.5 rounded bg-background/80 px-1.5 py-0.5 text-[11px]">{PHOTO_KIND_LABELS[p.kind]}</span>
              {editable ? (
                <div className="absolute right-1 top-1">
                  <ConfirmAction
                    trigger={
                      <Button variant="secondary" size="icon-sm" aria-label="Eliminar foto">
                        <Trash2 />
                      </Button>
                    }
                    title="¿Eliminar foto?"
                    description="Se borra el archivo definitivamente."
                    confirmLabel="Eliminar"
                    action={() => deleteRepairPhotoAction(orderId, p.id)}
                    onDone={() => router.refresh()}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editable ? (
        <div className="flex flex-wrap items-center gap-2">
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Tipo de foto" className="w-40">
            {PHOTO_KINDS.map((k) => (
              <option key={k} value={k}>
                {PHOTO_KIND_LABELS[k]}
              </option>
            ))}
          </NativeSelect>
          <input ref={input} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void upload(e.target.files)} />
          <Button type="button" variant="outline" size="sm" disabled={busy > 0} onClick={() => input.current?.click()}>
            {busy > 0 ? <Loader2 className="animate-spin" /> : <Camera />}
            {busy > 0 ? `Subiendo (${busy})…` : "Agregar fotos"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
