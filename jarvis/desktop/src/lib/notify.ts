// Avisos del sistema (en Windows, notificaciones del Centro de actividades).
import type { RoutineRun } from "./protocol";

export function notify(title: string, body: string): void {
  if (typeof Notification === "undefined") return;
  const show = () => {
    try {
      new Notification(title, { body: body.slice(0, 240) });
    } catch {
      /* sin soporte de notificaciones: el aviso queda en la vista de Automatizaciones */
    }
  };
  if (Notification.permission === "granted") show();
  else if (Notification.permission !== "denied") void Notification.requestPermission().then((p) => p === "granted" && show());
}

const RUN_TITLE: Record<string, string> = {
  done: "Rutina completada",
  error: "La rutina falló",
  cancelled: "Rutina detenida",
  refused: "Rutina rechazada",
  skipped: "Rutina salteada",
};

export function runNotification(run: RoutineRun): { title: string; body: string } {
  const title = `${RUN_TITLE[run.status] ?? "Rutina"}: ${run.routine ?? "sin nombre"}`;
  return { title, body: run.summary?.trim() || "Sin detalles." };
}
