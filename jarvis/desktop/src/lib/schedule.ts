// Conversión entre el formulario de rutinas y el horario que entiende el núcleo.
import type { Schedule } from "./api";

export const DAY_SHORT = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];

export interface ScheduleDraft {
  type: Schedule["type"];
  time: string; // HH:MM (diaria y mensual)
  days: number[]; // 0 = lunes
  at: string; // AAAA-MM-DDTHH:MM (una vez)
  day: number; // día del mes
  every: number; // intervalo
  unit: "minutes" | "hours";
}

export const emptyDraft = (): ScheduleDraft => ({
  type: "daily",
  time: "08:00",
  days: [0, 1, 2, 3, 4, 5, 6],
  at: "",
  day: 1,
  every: 1,
  unit: "hours",
});

export function draftToSchedule(d: ScheduleDraft): Schedule | string {
  switch (d.type) {
    case "daily":
      if (!d.days.length) return "Elige al menos un día";
      if (!/^\d{2}:\d{2}$/.test(d.time)) return "Indica la hora";
      return { type: "daily", time: d.time, days: [...d.days].sort((a, b) => a - b) };
    case "once":
      if (!d.at) return "Indica fecha y hora";
      return { type: "once", at: d.at.slice(0, 16) };
    case "monthly":
      if (!(d.day >= 1 && d.day <= 28)) return "El día del mes debe estar entre 1 y 28";
      if (!/^\d{2}:\d{2}$/.test(d.time)) return "Indica la hora";
      return { type: "monthly", day: d.day, time: d.time };
    case "interval": {
      const minutes = Math.round(d.every * (d.unit === "hours" ? 60 : 1));
      if (!(minutes >= 15 && minutes <= 10080)) return "El intervalo va de 15 minutos a 7 días";
      return { type: "interval", minutes };
    }
  }
}

export function scheduleToDraft(s: Schedule): ScheduleDraft {
  const d = emptyDraft();
  switch (s.type) {
    case "daily":
      return { ...d, type: "daily", time: s.time, days: s.days };
    case "once":
      return { ...d, type: "once", at: s.at };
    case "monthly":
      return { ...d, type: "monthly", day: s.day, time: s.time };
    case "interval":
      return s.minutes % 60 === 0
        ? { ...d, type: "interval", every: s.minutes / 60, unit: "hours" }
        : { ...d, type: "interval", every: s.minutes, unit: "minutes" };
  }
}
