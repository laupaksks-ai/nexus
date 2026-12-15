export type AppointmentStatus = "pending" | "confirmed" | "completed" | "cancelled" | "no_show";

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  pending: "Pendiente",
  confirmed: "Confirmado",
  completed: "Completado",
  cancelled: "Cancelado",
  no_show: "No asistió",
};
