export type MapStatus = "outbreak" | "active" | "follow_up" | "ok";

export interface MapPoint {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle: string;
  status: MapStatus;
  animals: number;
  followUp: number;
  activeIncidents: number;
  outbreaks: number;
  href?: string;
  /** Radio aproximado en metros cuando la ubicación es agregada por zona. */
  approxRadius?: number;
}

export const MAP_STATUS: Record<MapStatus, { label: string; color: string }> = {
  outbreak: { label: "Sospecha de brote", color: "#ef4444" },
  active: { label: "Casos activos", color: "#f59e0b" },
  follow_up: { label: "Animales en seguimiento", color: "#38bdf8" },
  ok: { label: "Sin novedades", color: "#10b981" },
};
