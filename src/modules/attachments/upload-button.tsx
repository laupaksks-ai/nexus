"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Camera, Loader2, Paperclip } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { resizeImage } from "@/lib/image-client";

/**
 * Sube fotos (redimensionadas en el dispositivo) o PDFs. En el celular, `capture`
 * abre directamente la cámara trasera.
 */
export function UploadButton({
  entityType,
  entityId,
  setProfile = false,
  accept = "image/*,application/pdf",
  capture = false,
  label = "Adjuntar archivo",
  variant = "outline",
}: {
  entityType: "animal" | "inspection" | "incident" | "health_event";
  entityId: string;
  setProfile?: boolean;
  accept?: string;
  capture?: boolean;
  label?: string;
  variant?: "outline" | "default" | "secondary";
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    let ok = 0;
    try {
      for (const file of Array.from(files).slice(0, 10)) {
        const blob = file.type.startsWith("image/") ? await resizeImage(file) : file;
        const fd = new FormData();
        fd.set("file", new File([blob], file.name.replace(/\.(heic|heif|png|webp)$/i, ".jpg"), { type: blob.type }));
        fd.set("entity_type", entityType);
        fd.set("entity_id", entityId);
        fd.set("client_uuid", crypto.randomUUID());
        if (setProfile) fd.set("set_profile", "1");
        const res = await fetch("/api/attachments", { method: "POST", body: fd });
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          toast.error(`${file.name}: ${body.error ?? "no se pudo subir."}`);
          continue;
        }
        ok++;
      }
      if (ok) {
        toast.success(ok === 1 ? (setProfile ? "Foto de perfil actualizada." : "Archivo adjuntado.") : `${ok} archivos adjuntados.`);
        router.refresh();
      }
    } catch {
      toast.error("Sin conexión: no se pudo subir. En modo campo, las fotos se guardan y se envían al reconectar.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={!setProfile}
        capture={capture ? "environment" : undefined}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => void upload(e.target.files)}
      />
      <Button type="button" variant={variant} size="sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : capture ? <Camera /> : <Paperclip />}
        {label}
      </Button>
    </>
  );
}
