"use client";

import { listOutbox, photosFor, removeFromOutbox, updateOutbox, updatePhoto, type OutboxItem } from "@/lib/offline/db";

export interface SyncItemResult {
  client_uuid: string;
  status: "created" | "duplicate" | "conflict" | "error";
  id?: string;
  message?: string;
}

export interface SyncSummary {
  sent: number;
  created: number;
  conflicts: number;
  errors: number;
  photosUploaded: number;
  offline: boolean;
}

let running: Promise<SyncSummary> | null = null;

/**
 * Envía al servidor los registros pendientes. Es seguro reintentar: cada
 * registro lleva su client_uuid y el servidor ignora los ya recibidos.
 * Los conflictos (p. ej. el animal fue dado de baja) quedan retenidos para
 * que la persona decida: forzar el envío o descartarlo.
 */
export function syncOutbox(): Promise<SyncSummary> {
  running ??= doSync().finally(() => {
    running = null;
  });
  return running;
}

async function doSync(): Promise<SyncSummary> {
  const summary: SyncSummary = { sent: 0, created: 0, conflicts: 0, errors: 0, photosUploaded: 0, offline: false };
  if (typeof navigator !== "undefined" && !navigator.onLine) return { ...summary, offline: true };

  const items = (await listOutbox()).filter((i) => i.status === "pending" || i.status === "error" || (i.status === "conflict" && i.force) || i.status === "syncing");
  const byOrg = new Map<string, OutboxItem[]>();
  for (const i of items) byOrg.set(i.org_id, [...(byOrg.get(i.org_id) ?? []), i]);

  for (const [orgId, group] of byOrg) {
    for (let k = 0; k < group.length; k += 20) {
      const batch = group.slice(k, k + 20);
      await Promise.all(batch.map((i) => updateOutbox(i.client_uuid, { status: "syncing", attempts: i.attempts + 1 })));
      let results: SyncItemResult[];
      try {
        const res = await fetch("/api/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ org_id: orgId, items: batch.map((i) => ({ client_uuid: i.client_uuid, type: i.type, payload: i.payload, force: Boolean(i.force) })) }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          const message = res.status === 401 ? "Tu sesión expiró: iniciá sesión de nuevo para sincronizar." : (body.error ?? `Error del servidor (${res.status}).`);
          await Promise.all(batch.map((i) => updateOutbox(i.client_uuid, { status: "error", error: message })));
          summary.errors += batch.length;
          continue;
        }
        results = (await res.json()).results as SyncItemResult[];
      } catch {
        // Sin red a mitad de camino: todo vuelve a pendiente, sin pérdida.
        await Promise.all(batch.map((i) => updateOutbox(i.client_uuid, { status: "pending" })));
        return { ...summary, offline: true };
      }

      summary.sent += batch.length;
      for (const r of results) {
        if (r.status === "created" || r.status === "duplicate") {
          summary.created += r.status === "created" ? 1 : 0;
          const ok = await uploadPhotos(r.client_uuid, batch.find((b) => b.client_uuid === r.client_uuid)!);
          summary.photosUploaded += ok.uploaded;
          if (ok.failed === 0) await removeFromOutbox(r.client_uuid);
          else await updateOutbox(r.client_uuid, { status: "error", server_id: r.id, error: "El registro se guardó, pero faltan fotos por subir. Reintentá." });
        } else if (r.status === "conflict") {
          summary.conflicts += 1;
          await updateOutbox(r.client_uuid, { status: "conflict", error: r.message, force: false });
        } else {
          summary.errors += 1;
          await updateOutbox(r.client_uuid, { status: "error", error: r.message });
        }
      }
    }
  }
  return summary;
}

async function uploadPhotos(uuid: string, item: OutboxItem) {
  const photos = (await photosFor(uuid)).filter((p) => p.status !== "synced");
  let uploaded = 0;
  let failed = 0;
  for (const p of photos) {
    const fd = new FormData();
    fd.set("org_id", item.org_id);
    fd.set("photo_uuid", p.id);
    fd.set("entity_uuid", uuid);
    fd.set("entity_type", item.type);
    fd.set("file", new File([p.blob], p.name, { type: p.type }));
    try {
      const res = await fetch("/api/sync/photo", { method: "POST", body: fd });
      if (res.ok) {
        await updatePhoto(p.id, { status: "synced" });
        uploaded += 1;
      } else {
        const body = await res.json().catch(() => ({}));
        await updatePhoto(p.id, { status: "error", error: body.error });
        failed += 1;
      }
    } catch {
      failed += 1;
    }
  }
  return { uploaded, failed };
}
