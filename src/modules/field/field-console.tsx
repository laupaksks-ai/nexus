"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AnimatePresence, m } from "motion/react";
import { EASE_OUT } from "@/lib/motion";
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardPlus, CloudDownload, CloudOff, Loader2, NotebookPen, RefreshCw, Search, Send, Trash2, WifiOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useOnline } from "@/components/pwa/connectivity";
import { GENERAL_STATE, HEALTH_EVENT_KIND, HEALTH_STATUS, SEX_LABELS } from "@/lib/labels";
import { formatDate, formatDateTime } from "@/lib/format";
import { addToOutbox, discardOutboxItem, getOfflineAnimal, getSnapshot, listOfflineAnimals, listOutbox, onOutboxChange, saveSnapshot, updateOutbox, type OfflineAnimal, type OutboxItem } from "@/lib/offline/db";
import { syncOutbox } from "@/lib/offline/sync";
import type { AnimalSex, HealthEventKind, HealthStatus } from "@/types/domain";

type Snapshot = Awaited<ReturnType<typeof getSnapshot>>;

const STATUS_LABEL: Record<OutboxItem["status"], { label: string; variant: "secondary" | "info" | "warning" | "destructive" | "success" }> = {
  pending: { label: "Pendiente", variant: "secondary" },
  syncing: { label: "Enviando…", variant: "info" },
  conflict: { label: "Conflicto", variant: "warning" },
  error: { label: "Error", variant: "destructive" },
  synced: { label: "Enviado", variant: "success" },
};

const TYPE_LABEL: Record<OutboxItem["type"], string> = { inspection: "Inspección", note: "Observación", incident: "Caso sanitario", health_event: "Actuación" };

export function FieldConsole({ orgId, orgName, canWrite }: { orgId: string; orgName: string; canWrite: boolean }) {
  const online = useOnline();
  const params = useSearchParams();
  const animalId = params.get("animal");
  const [snapshot, setSnapshot] = useState<Snapshot>(null);
  const [count, setCount] = useState(0);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  const [stale, setStale] = useState(false);

  const reload = useCallback(() => {
    let alive = true;
    Promise.all([getSnapshot(), listOfflineAnimals(), listOutbox()])
      .then(([s, animals, items]) => {
        if (!alive) return;
        setSnapshot(s);
        setCount(animals.length);
        setOutbox(items);
        setStale(s ? Date.now() - new Date(s.synced_at).getTime() > 7 * 86_400_000 : false);
      })
      .catch((e) => alive && setStorageError(e instanceof Error ? e.message : "No se pudo abrir el almacenamiento local."));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    // Lee IndexedDB (sistema externo) y se vuelve a leer ante cada cambio de la cola.
    let cancel = reload();
    const off = onOutboxChange(() => {
      cancel();
      cancel = reload();
    });
    return () => {
      cancel();
      off();
    };
  }, [reload]);

  async function download() {
    setDownloading(true);
    try {
      const res = await fetch("/api/field/snapshot", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Error del servidor (${res.status}).`);
      await saveSnapshot(body.snapshot, body.animals as OfflineAnimal[]);
      navigator.serviceWorker?.ready.then((reg) => reg.active?.postMessage({ type: "CACHE_FIELD_PAGES" })).catch(() => undefined);
      toast.success(`Copia de trabajo lista: ${body.animals.length} animales disponibles sin conexión.`);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo descargar la copia.");
    } finally {
      setDownloading(false);
    }
  }

  async function syncNow() {
    setSyncing(true);
    try {
      const r = await syncOutbox();
      if (r.offline) toast.warning("Sin conexión: los registros siguen guardados en el dispositivo.");
      else if (r.sent === 0) toast.info("No hay registros para enviar.");
      else {
        const parts = [`${r.created} enviados`];
        if (r.conflicts) parts.push(`${r.conflicts} con conflicto`);
        if (r.errors) parts.push(`${r.errors} con error`);
        if (r.photosUploaded) parts.push(`${r.photosUploaded} fotos`);
        (r.conflicts || r.errors ? toast.warning : toast.success)(`Sincronización: ${parts.join(", ")}.`);
      }
    } finally {
      setSyncing(false);
      reload();
    }
  }

  const otherOrg = snapshot && snapshot.org_id !== orgId;

  if (storageError) {
    return (
      <Card className="border-destructive/40">
        <CardContent className="flex items-start gap-3 pt-6 text-sm">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
          <p>{storageError} El modo sin conexión necesita un navegador con almacenamiento local habilitado (no funciona en navegación privada en algunos navegadores).</p>
        </CardContent>
      </Card>
    );
  }

  if (animalId) return <OfflineAnimalView id={animalId} canWrite={canWrite && Boolean(snapshot?.can_write)} />;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              {online ? <CloudDownload className="size-4 text-primary" /> : <WifiOff className="size-4 text-warning" />}
              Copia de trabajo
            </CardTitle>
            <CardDescription>
              Descargá los animales de <strong className="text-foreground">{orgName}</strong> antes de salir al campo. Sin conexión vas a poder identificarlos (también por QR), registrar inspecciones, observaciones y casos con fotos.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {snapshot ? (
              <dl className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Organización</dt>
                  <dd className="font-medium">{snapshot.org_name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Animales guardados</dt>
                  <dd className="font-medium tabular-nums">{count}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Última descarga</dt>
                  <dd className={stale ? "font-medium text-warning" : "font-medium"}>
                    {formatDateTime(snapshot.synced_at)}
                    {stale ? " · conviene actualizarla" : ""}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="rounded-lg border border-dashed p-3 text-muted-foreground">Este dispositivo todavía no tiene una copia de trabajo.</p>
            )}
            {otherOrg ? <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning">La copia guardada es de otra organización. Descargala de nuevo para trabajar con {orgName}.</p> : null}
            <Button onClick={download} disabled={!online || downloading}>
              {downloading ? <Loader2 className="animate-spin" /> : <CloudDownload />}
              {snapshot ? "Actualizar copia" : "Descargar copia de trabajo"}
            </Button>
            {!online ? <p className="text-xs text-muted-foreground">Necesitás conexión para descargar o actualizar la copia.</p> : null}
            <p className="text-xs text-muted-foreground">
              La copia no incluye datos de propietarios ni ubicaciones. Se borra de este dispositivo al cerrar sesión. VETGUARD Intelligence no funciona sin conexión.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Registrar en campo</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2">
            <Button asChild variant="outline" disabled={!canWrite}>
              <Link href="/inspections/new">
                <ClipboardPlus />
                Inspección
              </Link>
            </Button>
            <Button asChild variant="outline" disabled={!canWrite}>
              <Link href="/incidents/new">
                <AlertTriangle />
                Caso sanitario
              </Link>
            </Button>
            <Button asChild variant="outline" className="col-span-2">
              <Link href="/scan">
                <Search />
                Identificar animal (QR, caravana o búsqueda)
              </Link>
            </Button>
          </CardContent>
        </Card>

        {snapshot && !otherOrg ? <OfflineAnimalList /> : null}
      </div>

      <Card id="pendientes" className="scroll-mt-20 content-start">
        <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">Pendientes de sincronizar</CardTitle>
            <CardDescription>Registros guardados en este dispositivo. Se envían solos al recuperar la conexión.</CardDescription>
          </div>
          <Button size="sm" onClick={syncNow} disabled={!online || syncing || outbox.length === 0}>
            <RefreshCw className={syncing ? "animate-spin" : undefined} />
            {syncing ? "Sincronizando…" : "Sincronizar"}
          </Button>
        </CardHeader>
        <CardContent className="grid gap-2">
          {/* Al sincronizarse, cada registro sale deslizándose; el estado vacío entra con un pop. */}
          <AnimatePresence initial={false} mode="popLayout">
            {outbox.length === 0 ? (
              <m.p
                key="empty"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1, transition: { duration: 0.26, ease: EASE_OUT, delay: 0.1 } }}
                exit={{ opacity: 0, transition: { duration: 0.12 } }}
                className="flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground"
              >
                <CheckCircle2 className="size-4 text-success" />
                No hay registros pendientes en este dispositivo.
              </m.p>
            ) : (
              outbox.map((item) => (
                <m.div
                  key={item.client_uuid}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0, transition: { duration: 0.26, ease: EASE_OUT } }}
                  exit={{ opacity: 0, x: 40, transition: { duration: 0.2, ease: EASE_OUT } }}
                >
                  <OutboxRow item={item} online={online} />
                </m.div>
              ))
            )}
          </AnimatePresence>
        </CardContent>
      </Card>
    </div>
  );
}

function OutboxRow({ item, online }: { item: OutboxItem; online: boolean }) {
  const st = STATUS_LABEL[item.status];
  async function force() {
    await updateOutbox(item.client_uuid, { force: true, status: "conflict" });
    if (online) {
      const r = await syncOutbox();
      if (r.created) toast.success("Registro enviado.");
    } else toast.info("Se enviará al recuperar la conexión.");
  }
  async function discard() {
    await discardOutboxItem(item.client_uuid);
    toast.success("Registro descartado de este dispositivo.");
  }
  return (
    <div className="rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{TYPE_LABEL[item.type]}</Badge>
        <Badge variant={st.variant}>{st.label}</Badge>
        <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(item.created_at)}</span>
      </div>
      <p className="mt-2 font-medium">{item.label}</p>
      {item.error ? <p className="mt-1 text-xs text-muted-foreground">{item.error}</p> : null}
      {item.status === "conflict" || item.status === "error" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {item.status === "conflict" ? (
            <Button size="sm" variant="outline" onClick={force}>
              <Send />
              Enviar igual
            </Button>
          ) : null}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button size="sm" variant="ghost" className="text-destructive">
                <Trash2 />
                Descartar
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Descartar este registro?</AlertDialogTitle>
                <AlertDialogDescription>
                  “{item.label}” nunca llegó al servidor. Si lo descartás se borra de este dispositivo junto con sus fotos y no se puede recuperar.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Conservar</AlertDialogCancel>
                <AlertDialogAction onClick={discard} className={buttonVariants({ variant: "destructive" })}>
                  Descartar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      ) : null}
    </div>
  );
}

function OfflineAnimalList() {
  const [all, setAll] = useState<OfflineAnimal[]>([]);
  const [q, setQ] = useState("");
  useEffect(() => {
    listOfflineAnimals()
      .then(setAll)
      .catch(() => setAll([]));
  }, []);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return all.filter((a) => !t || [a.name, a.code, a.tag_number, a.microchip, a.establishment_name].some((v) => v?.toLowerCase().includes(t))).slice(0, 30);
  }, [all, q]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Animales en el dispositivo</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2">
        <Input placeholder="Buscar por nombre, código, caravana o chip" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="divide-y rounded-lg border">
          {list.map((a) => (
            <li key={a.id}>
              <Link href={`/field?animal=${a.id}`} className="flex items-center justify-between gap-2 px-3 py-2 text-sm hover:bg-muted/50">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{a.name ?? a.code}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {a.code} · {a.species_name}
                    {a.establishment_name ? ` · ${a.establishment_name}` : ""}
                  </span>
                </span>
                <Badge variant={HEALTH_STATUS[a.health_status as HealthStatus]?.variant ?? "secondary"}>{HEALTH_STATUS[a.health_status as HealthStatus]?.label ?? a.health_status}</Badge>
              </Link>
            </li>
          ))}
          {list.length === 0 ? <li className="px-3 py-4 text-sm text-muted-foreground">Sin resultados.</li> : null}
        </ul>
      </CardContent>
    </Card>
  );
}

function OfflineAnimalView({ id, canWrite }: { id: string; canWrite: boolean }) {
  const router = useRouter();
  const [animal, setAnimal] = useState<(OfflineAnimal & { org_id: string }) | null | undefined>(undefined);
  const [body, setBody] = useState("");
  const [concern, setConcern] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getOfflineAnimal(id)
      .then(setAnimal)
      .catch(() => setAnimal(null));
  }, [id]);

  if (animal === undefined) return <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />;
  if (!animal) {
    return (
      <Card>
        <CardContent className="grid gap-3 pt-6 text-sm">
          <p>Este animal no está en la copia de trabajo del dispositivo. Actualizá la copia con conexión.</p>
          <Button variant="outline" onClick={() => router.push("/field")}>
            <ArrowLeft />
            Volver
          </Button>
        </CardContent>
      </Card>
    );
  }

  async function saveNote(e: React.FormEvent) {
    e.preventDefault();
    if (!animal || !body.trim()) return;
    setSaving(true);
    try {
      const client_uuid = crypto.randomUUID();
      await addToOutbox({ client_uuid, org_id: animal.org_id, type: "note", payload: { animal_id: animal.id, body: body.trim(), is_concern: concern, client_uuid }, label: `Observación · ${animal.name ?? animal.code}` });
      setBody("");
      setConcern(false);
      toast.success("Observación guardada en el dispositivo.", { icon: <CloudOff className="size-4" /> });
      if (navigator.onLine) void syncOutbox();
    } catch {
      toast.error("No se pudo guardar en el dispositivo.");
    } finally {
      setSaving(false);
    }
  }

  const hs = HEALTH_STATUS[animal.health_status as HealthStatus];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <Button variant="ghost" size="sm" className="-ml-2 w-fit" onClick={() => router.push("/field")}>
            <ArrowLeft />
            Modo campo
          </Button>
          <CardTitle className="flex flex-wrap items-center gap-2">
            {animal.name ?? animal.code}
            <Badge variant={hs?.variant ?? "secondary"}>{hs?.label ?? animal.health_status}</Badge>
          </CardTitle>
          <CardDescription>Datos de la copia local. Pueden no reflejar cambios posteriores a la última descarga.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            {[
              ["Código", animal.code],
              ["Especie", animal.species_name],
              ["Raza", animal.breed],
              ["Sexo", SEX_LABELS[animal.sex as AnimalSex] ?? animal.sex],
              ["Nacimiento", animal.birth_date ? formatDate(animal.birth_date) : null],
              ["Pelaje / color", animal.color],
              ["Caravana", animal.tag_number],
              ["Microchip", animal.microchip],
              ["Establecimiento", animal.establishment_name],
              ["Señas", animal.markings],
            ].map(([k, v]) => (
              <div key={k as string} className={k === "Señas" ? "col-span-2" : undefined}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="font-medium">{v || "—"}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-1 rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">Última inspección</p>
            {animal.last_inspection ? (
              <p>
                {formatDate(animal.last_inspection.performed_at)}
                {animal.last_inspection.general_state ? ` · ${GENERAL_STATE[animal.last_inspection.general_state]?.label ?? animal.last_inspection.general_state}` : ""}
                {animal.last_inspection.body_condition != null ? ` · CC ${animal.last_inspection.body_condition}` : ""}
              </p>
            ) : (
              <p className="text-muted-foreground">Sin inspecciones registradas.</p>
            )}
            {animal.open_incidents > 0 ? <p className="text-warning">{animal.open_incidents} caso(s) sanitario(s) abierto(s)</p> : null}
          </div>
          {animal.recent_events.length ? (
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Actuaciones recientes</p>
              <ul className="grid gap-1">
                {animal.recent_events.map((e, i) => (
                  <li key={i}>
                    {formatDate(e.event_date)} · {HEALTH_EVENT_KIND[e.kind as HealthEventKind] ?? e.kind}
                    {e.product ? ` · ${e.product}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {animal.pending_tasks.length ? (
            <div>
              <p className="mb-1 text-xs text-muted-foreground">Tareas pendientes</p>
              <ul className="grid gap-1">
                {animal.pending_tasks.map((t, i) => (
                  <li key={i}>
                    {formatDate(t.due_date)} · {t.title}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {canWrite ? (
        <div className="grid content-start gap-4">
          <Card>
            <CardContent className="grid grid-cols-2 gap-2 pt-6">
              <Button asChild>
                <Link href={`/inspections/new?animal=${animal.id}`}>
                  <ClipboardPlus />
                  Inspección
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/incidents/new?animal=${animal.id}`}>
                  <AlertTriangle />
                  Caso sanitario
                </Link>
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <NotebookPen className="size-4" />
                Observación rápida
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={saveNote} className="grid gap-3">
                <Label htmlFor="note" className="sr-only">
                  Observación
                </Label>
                <Textarea id="note" rows={4} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Qué observaste, dónde y cuándo" required />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={concern} onChange={(e) => setConcern(e.target.checked)} className="size-4 accent-primary" />
                  Marcar como motivo de preocupación
                </label>
                <Button type="submit" disabled={saving || !body.trim()}>
                  {saving ? <Loader2 className="animate-spin" /> : <NotebookPen />}
                  Guardar observación
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
