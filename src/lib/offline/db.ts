"use client";

/**
 * Almacenamiento local (IndexedDB) para el trabajo sin conexión.
 *
 *  - snapshot: copia de solo lectura de los animales, especies y
 *    establecimientos de la organización, para consultar fichas en el campo.
 *  - outbox:   registros creados sin conexión (inspecciones, observaciones,
 *    incidentes, actuaciones). Cada uno tiene un client_uuid: el servidor lo
 *    usa para que reenviar nunca duplique (sincronización idempotente).
 *  - photos:   fotografías asociadas a un registro del outbox (Blob).
 *
 * Nada se borra del outbox hasta que el servidor confirma la recepción.
 */
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

export type OutboxType = "inspection" | "note" | "incident" | "health_event";
export type OutboxStatus = "pending" | "syncing" | "error" | "conflict" | "synced";

export interface OfflineAnimal {
  id: string;
  code: string;
  name: string | null;
  species_id: string;
  species_name: string;
  breed: string | null;
  sex: string;
  birth_date: string | null;
  color: string | null;
  markings: string | null;
  tag_number: string | null;
  microchip: string | null;
  establishment_id: string | null;
  establishment_name: string | null;
  health_status: string;
  qr_token: string;
  last_inspection: { performed_at: string; body_condition: number | null; general_state: string | null } | null;
  open_incidents: number;
  pending_tasks: { title: string; due_date: string }[];
  recent_events: { kind: string; event_date: string; product: string | null }[];
}

export interface OutboxItem {
  client_uuid: string;
  org_id: string;
  type: OutboxType;
  payload: Record<string, unknown>;
  label: string; // descripción legible para la lista de pendientes
  created_at: string;
  status: OutboxStatus;
  attempts: number;
  error?: string;
  server_id?: string;
  force?: boolean;
}

export interface OfflinePhoto {
  id: string; // también es el client_uuid del adjunto en el servidor
  outbox_uuid: string;
  blob: Blob;
  name: string;
  type: string;
  status: "pending" | "synced" | "error";
  error?: string;
}

interface Snapshot {
  key: "snapshot";
  org_id: string;
  org_name: string;
  synced_at: string;
  species: { id: string; name: string }[];
  establishments: { id: string; name: string; zone: string | null }[];
  can_write: boolean;
}

interface VetguardDB extends DBSchema {
  meta: { key: string; value: Snapshot };
  animals: { key: string; value: OfflineAnimal & { org_id: string }; indexes: { org: string } };
  outbox: { key: string; value: OutboxItem; indexes: { status: OutboxStatus } };
  photos: { key: string; value: OfflinePhoto; indexes: { outbox: string } };
}

let dbPromise: Promise<IDBPDatabase<VetguardDB>> | null = null;

export function offlineDb() {
  if (typeof indexedDB === "undefined") throw new Error("Este navegador no permite almacenamiento local.");
  dbPromise ??= openDB<VetguardDB>("vetguard", 1, {
    upgrade(db) {
      db.createObjectStore("meta", { keyPath: "key" });
      const animals = db.createObjectStore("animals", { keyPath: "id" });
      animals.createIndex("org", "org_id");
      const outbox = db.createObjectStore("outbox", { keyPath: "client_uuid" });
      outbox.createIndex("status", "status");
      const photos = db.createObjectStore("photos", { keyPath: "id" });
      photos.createIndex("outbox", "outbox_uuid");
    },
  });
  return dbPromise;
}

/** Reemplaza la copia local por una nueva descarga del servidor. */
export async function saveSnapshot(snapshot: Omit<Snapshot, "key">, animals: OfflineAnimal[]) {
  const db = await offlineDb();
  const tx = db.transaction(["meta", "animals"], "readwrite");
  await tx.objectStore("animals").clear();
  for (const a of animals) await tx.objectStore("animals").put({ ...a, org_id: snapshot.org_id });
  await tx.objectStore("meta").put({ key: "snapshot", ...snapshot });
  await tx.done;
}

export async function getSnapshot() {
  const db = await offlineDb();
  return (await db.get("meta", "snapshot")) ?? null;
}

export async function listOfflineAnimals() {
  const db = await offlineDb();
  return db.getAll("animals");
}

export async function getOfflineAnimal(id: string) {
  const db = await offlineDb();
  return (await db.get("animals", id)) ?? null;
}

export async function findOfflineAnimalByToken(token: string) {
  const all = await listOfflineAnimals();
  return all.find((a) => a.qr_token === token) ?? null;
}

export async function addToOutbox(item: Omit<OutboxItem, "status" | "attempts" | "created_at">, photos: { blob: Blob; name: string; type: string }[] = []) {
  const db = await offlineDb();
  const tx = db.transaction(["outbox", "photos"], "readwrite");
  await tx.objectStore("outbox").put({ ...item, status: "pending", attempts: 0, created_at: new Date().toISOString() });
  for (const p of photos) {
    await tx.objectStore("photos").put({ id: crypto.randomUUID(), outbox_uuid: item.client_uuid, blob: p.blob, name: p.name, type: p.type, status: "pending" });
  }
  await tx.done;
  notifyOutboxChange();
}

export async function listOutbox() {
  const db = await offlineDb();
  const items = await db.getAll("outbox");
  return items.sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export async function updateOutbox(uuid: string, patch: Partial<OutboxItem>) {
  const db = await offlineDb();
  const item = await db.get("outbox", uuid);
  if (!item) return;
  await db.put("outbox", { ...item, ...patch });
  notifyOutboxChange();
}

export async function removeFromOutbox(uuid: string) {
  const db = await offlineDb();
  const tx = db.transaction(["outbox", "photos"], "readwrite");
  await tx.objectStore("outbox").delete(uuid);
  const photos = await tx.objectStore("photos").index("outbox").getAllKeys(uuid);
  for (const k of photos) await tx.objectStore("photos").delete(k);
  await tx.done;
  notifyOutboxChange();
}

export async function photosFor(uuid: string) {
  const db = await offlineDb();
  return db.getAllFromIndex("photos", "outbox", uuid);
}

export async function updatePhoto(id: string, patch: Partial<OfflinePhoto>) {
  const db = await offlineDb();
  const p = await db.get("photos", id);
  if (p) await db.put("photos", { ...p, ...patch });
}

export async function pendingCount() {
  const items = await listOutbox();
  return items.filter((i) => i.status !== "synced").length;
}

const EVENT = "vetguard:outbox";
export function notifyOutboxChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}
export function onOutboxChange(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/**
 * Borra la copia de trabajo (animales y metadatos) del dispositivo. Los
 * registros pendientes de enviar se conservan para no perder trabajo de campo.
 */
export async function clearSnapshot() {
  if (typeof indexedDB === "undefined") return;
  const db = await offlineDb();
  const tx = db.transaction(["meta", "animals"], "readwrite");
  await tx.objectStore("animals").clear();
  await tx.objectStore("meta").clear();
  await tx.done;
}

/** Descarta un registro pendiente (y sus fotos) por decisión explícita del usuario. */
export const discardOutboxItem = removeFromOutbox;
