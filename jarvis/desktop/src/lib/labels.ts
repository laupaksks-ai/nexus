import type { OrbMode } from "../components/CoreOrb";

export const STATUS_LABEL: Record<OrbMode, string> = {
  idle: "En línea",
  thinking: "Procesando",
  acting: "Ejecutando",
  waiting_confirmation: "Esperando autorización",
  offline: "Sin conexión",
};

export const LEVEL_LABEL: Record<number, { name: string; detail: string }> = {
  1: { name: "Consulta", detail: "Analiza, investiga y responde. No ejecuta acciones en el equipo." },
  2: {
    name: "Asistencia",
    detail: "Acciones seguras con tu confirmación, salvo las de la lista permitida. Lo sensible siempre se confirma.",
  },
  3: {
    name: "Autonomía controlada",
    detail: "Completa secuencias de acciones seguras por sí mismo. Lo sensible siempre se confirma.",
  },
};

export const DECISION_LABEL: Record<string, string> = {
  allowed: "Permitida",
  confirm: "Requiere autorización",
  confirmed: "Autorizada",
  denied: "Denegada",
  blocked: "Bloqueada",
};

export const RISK_LABEL: Record<string, string> = {
  read: "Lectura",
  action: "Acción",
  sensitive: "Sensible",
  forbidden: "Prohibida",
};

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("es-AR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)} M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} k`;
  return String(n);
}

export const EVENT_LABEL: Record<string, string> = {
  tool_call: "Herramienta",
  stop: "Detenido",
  settings_changed: "Ajustes",
  secret_changed: "Credenciales",
  conversation_deleted: "Conversación eliminada",
};
