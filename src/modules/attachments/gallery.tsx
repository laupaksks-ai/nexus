"use client";

import { useRouter } from "next/navigation";
import { FileText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteAttachmentAction } from "@/modules/attachments/actions";

export interface GalleryItem {
  id: string;
  url: string | null;
  file_name: string;
  kind: "photo" | "document";
  caption: string | null;
  created: string;
  size: string;
}

export function Gallery({ items, canDelete }: { items: GalleryItem[]; canDelete: boolean }) {
  const router = useRouter();
  const photos = items.filter((i) => i.kind === "photo");
  const docs = items.filter((i) => i.kind === "document");
  const del = (i: GalleryItem) =>
    canDelete ? (
      <ConfirmAction
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${i.file_name}`} className="text-muted-foreground hover:text-destructive">
            <Trash2 />
          </Button>
        }
        title="Eliminar archivo"
        description="El archivo se borra del almacenamiento. Queda constancia en la auditoría."
        confirmLabel="Eliminar"
        action={() => deleteAttachmentAction(i.id)}
        onDone={() => router.refresh()}
      />
    ) : null;
  return (
    <div className="grid gap-6">
      {photos.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {photos.map((p) => (
            <li key={p.id} className="group overflow-hidden rounded-xl border border-border bg-muted">
              <a href={p.url ?? "#"} target="_blank" rel="noreferrer" className="block aspect-square">
                {p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- URL firmada de Storage
                  <img src={p.url} alt={p.caption ?? p.file_name} loading="lazy" className="size-full object-cover transition-transform group-hover:scale-[1.03]" />
                ) : null}
              </a>
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs text-muted-foreground">
                <span className="truncate">{p.created}</span>
                {del(p)}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {docs.length ? (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <a href={d.url ?? "#"} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate hover:text-primary">
                {d.file_name}
              </a>
              <span className="text-xs text-muted-foreground">
                {d.size} · {d.created}
              </span>
              {del(d)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
