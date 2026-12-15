import type { Database } from "@/types/database";

export type RepairStatus = Database["public"]["Tables"]["repair_orders"]["Row"]["status"];

export const REPAIR_STATUSES: readonly RepairStatus[] = [
  "received",
  "diagnosing",
  "quote_sent",
  "awaiting_approval",
  "awaiting_parts",
  "repairing",
  "testing",
  "ready",
  "delivered",
  "canceled",
];

export const STATUS_LABELS: Record<RepairStatus, string> = {
  received: "Recibido",
  diagnosing: "En diagnóstico",
  quote_sent: "Presupuesto enviado",
  awaiting_approval: "Esperando aprobación",
  awaiting_parts: "Esperando repuesto",
  repairing: "En reparación",
  testing: "En prueba",
  ready: "Listo para retirar",
  delivered: "Entregado",
  canceled: "Cancelado",
};

export type StatusTone = "default" | "secondary" | "warning" | "success" | "info" | "destructive" | "outline";
export const STATUS_TONES: Record<RepairStatus, StatusTone> = {
  received: "secondary",
  diagnosing: "info",
  quote_sent: "warning",
  awaiting_approval: "warning",
  awaiting_parts: "warning",
  repairing: "info",
  testing: "info",
  ready: "success",
  delivered: "outline",
  canceled: "destructive",
};

export const CLOSED_STATUSES: readonly RepairStatus[] = ["delivered", "canceled"];

/** Espejo de public.repair_transition_allowed(): la base valida igual. */
export function transitionAllowed(from: RepairStatus, to: RepairStatus): boolean {
  return from !== to && !CLOSED_STATUSES.includes(from) && to !== "received" && to !== "canceled" && (to !== "delivered" || from === "ready");
}

export function isRepairStatus(v: unknown): v is RepairStatus {
  return typeof v === "string" && (REPAIR_STATUSES as readonly string[]).includes(v);
}
