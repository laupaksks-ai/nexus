import type { Alert } from "@/types/domain";

/** Destino al que lleva una alerta (el registro que la originó). */
export function alertHref(a: Pick<Alert, "id" | "incident_id" | "animal_id" | "task_id" | "due_date" | "establishment_id">): string {
  if (a.incident_id) return `/incidents/${a.incident_id}`;
  if (a.task_id && a.due_date) return `/calendar?date=${a.due_date}&task=${a.task_id}`;
  if (a.animal_id) return `/animals/${a.animal_id}`;
  if (a.establishment_id) return `/establishments/${a.establishment_id}`;
  return `/alerts?focus=${a.id}`;
}
