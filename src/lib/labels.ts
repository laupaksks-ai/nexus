/**
 * Etiquetas en español y variantes visuales de los valores del dominio.
 * Fuente única para listas, fichas, filtros e informes PDF.
 */
import type { AlertSeverity, AlertStatus, AnimalSex, HealthEventKind, HealthStatus, IncidentStatus, Severity, TaskKind, TaskPriority, TaskStatus, Urgency } from "@/types/domain";

export type BadgeVariant = "default" | "secondary" | "outline" | "success" | "warning" | "destructive" | "info";

export const SEX_LABELS: Record<AnimalSex, string> = { male: "Macho", female: "Hembra", unknown: "Sin determinar" };

export const HEALTH_STATUS: Record<HealthStatus, { label: string; variant: BadgeVariant; followUp: boolean }> = {
  healthy: { label: "Sano / sin novedades", variant: "success", followUp: false },
  observation: { label: "En observación", variant: "info", followUp: true },
  sick: { label: "Con signos clínicos", variant: "warning", followUp: true },
  treatment: { label: "En tratamiento", variant: "warning", followUp: true },
  isolation: { label: "Aislamiento indicado", variant: "destructive", followUp: true },
  deceased: { label: "Fallecido", variant: "secondary", followUp: false },
  transferred: { label: "Baja / transferido", variant: "secondary", followUp: false },
};
export const FOLLOW_UP_STATUSES = (Object.keys(HEALTH_STATUS) as HealthStatus[]).filter((s) => HEALTH_STATUS[s].followUp);

export const HEALTH_EVENT_KIND: Record<HealthEventKind, string> = {
  vaccination: "Vacunación",
  deworming: "Desparasitación",
  treatment: "Tratamiento (indicado por veterinario)",
  vet_control: "Control veterinario",
  exam: "Estudio / análisis",
  procedure: "Procedimiento",
  other: "Otra actuación",
};

export const SEVERITY: Record<Severity, { label: string; variant: BadgeVariant }> = {
  low: { label: "Baja", variant: "secondary" },
  moderate: { label: "Moderada", variant: "info" },
  high: { label: "Alta", variant: "warning" },
  critical: { label: "Crítica", variant: "destructive" },
};

export const INCIDENT_STATUS: Record<IncidentStatus, { label: string; variant: BadgeVariant }> = {
  open: { label: "Abierto", variant: "warning" },
  monitoring: { label: "En seguimiento", variant: "info" },
  resolved: { label: "Resuelto", variant: "success" },
  closed: { label: "Cerrado", variant: "secondary" },
  dismissed: { label: "Descartado", variant: "outline" },
};

export const ALERT_SEVERITY: Record<AlertSeverity, { label: string; variant: BadgeVariant; rank: number }> = {
  critical: { label: "Crítica", variant: "destructive", rank: 0 },
  high: { label: "Alta", variant: "warning", rank: 1 },
  moderate: { label: "Moderada", variant: "info", rank: 2 },
  info: { label: "Informativa", variant: "secondary", rank: 3 },
};

export const ALERT_STATUS: Record<AlertStatus, string> = {
  open: "Pendiente",
  acknowledged: "En curso",
  resolved: "Resuelta",
  dismissed: "Descartada",
};

export const TASK_KIND: Record<TaskKind, string> = {
  vaccination: "Vacunación",
  deworming: "Desparasitación",
  inspection: "Inspección",
  vet_control: "Control veterinario",
  treatment_followup: "Seguimiento de tratamiento",
  follow_up: "Seguimiento",
  reminder: "Recordatorio",
  other: "Otra",
};

export const TASK_STATUS: Record<TaskStatus, string> = { pending: "Pendiente", done: "Completada", cancelled: "Cancelada" };

export const TASK_PRIORITY: Record<TaskPriority, { label: string; variant: BadgeVariant }> = {
  low: { label: "Baja", variant: "secondary" },
  normal: { label: "Normal", variant: "outline" },
  high: { label: "Alta", variant: "warning" },
  urgent: { label: "Urgente", variant: "destructive" },
};

export const BEHAVIOR: Record<string, string> = {
  normal: "Normal",
  apathetic: "Apático / decaído",
  restless: "Inquieto",
  aggressive: "Agresivo",
  isolated: "Se aísla del grupo",
  other: "Otro",
};

export const FEEDING: Record<string, string> = {
  normal: "Normal",
  reduced: "Disminuida",
  absent: "No come",
  increased: "Aumentada",
  unknown: "Sin dato",
};

export const GENERAL_STATE: Record<string, { label: string; variant: BadgeVariant }> = {
  good: { label: "Bueno", variant: "success" },
  fair: { label: "Regular", variant: "info" },
  poor: { label: "Malo", variant: "warning" },
  critical: { label: "Crítico", variant: "destructive" },
};

export const INSPECTION_KIND: Record<string, string> = {
  individual: "Individual",
  group: "Grupo / lote",
  biosecurity: "Bioseguridad",
};

export const ESTABLISHMENT_KIND: Record<string, string> = {
  campo: "Campo / estancia",
  tambo: "Tambo",
  haras: "Haras / caballeriza",
  feedlot: "Feedlot / engorde",
  granja: "Granja",
  refugio: "Refugio / canil",
  clinica: "Clínica veterinaria",
  domicilio: "Domicilio particular",
  via_publica: "Vía pública",
  otro: "Otro",
};

export const URGENCY: Record<Urgency, { label: string; variant: BadgeVariant; description: string }> = {
  emergency: { label: "Emergencia", variant: "destructive", description: "Contactar al veterinario de inmediato." },
  urgent: { label: "Urgente", variant: "warning", description: "Evaluación veterinaria dentro de las próximas horas." },
  priority: { label: "Prioritaria", variant: "info", description: "Programar evaluación veterinaria en los próximos días." },
  routine: { label: "De rutina", variant: "secondary", description: "Seguimiento habitual; consultar si aparecen cambios." },
};

export const PROTOCOL_KIND: Record<string, string> = {
  vaccination: "Vacunación",
  deworming: "Desparasitación",
  vet_control: "Control veterinario",
  inspection: "Inspección",
};

/** Edad legible a partir de la fecha de nacimiento. */
export function ageLabel(birthDate: string | null, estimated = false, today = new Date()): string {
  if (!birthDate) return "Sin dato";
  const b = new Date(`${birthDate}T12:00:00`);
  let months = (today.getFullYear() - b.getFullYear()) * 12 + (today.getMonth() - b.getMonth());
  if (today.getDate() < b.getDate()) months -= 1;
  const prefix = estimated ? "≈ " : "";
  if (months < 1) {
    const days = Math.max(0, Math.floor((today.getTime() - b.getTime()) / 86_400_000));
    return `${prefix}${days} ${days === 1 ? "día" : "días"}`;
  }
  if (months < 24) return `${prefix}${months} ${months === 1 ? "mes" : "meses"}`;
  const years = Math.floor(months / 12);
  return `${prefix}${years} años`;
}

export function animalLabel(a: { name: string | null; code: string }): string {
  return a.name ? `${a.name} · ${a.code}` : a.code;
}
