import type { AccessStatus } from "@/types/domain";

export interface AccessNotice {
  tone: "info" | "warning" | "danger";
  text: string;
}

/** Mensaje a mostrar según el estado de la suscripción. null = nada que avisar. */
export function accessNotice(access: AccessStatus | null, now: Date = new Date()): AccessNotice | null {
  if (!access) return null;
  switch (access.status) {
    case "trial": {
      if (!access.trial_ends_at) return null;
      const days = Math.ceil((new Date(access.trial_ends_at).getTime() - now.getTime()) / 86_400_000);
      if (days < 0) return { tone: "danger", text: "Tu período de prueba terminó." };
      return { tone: days <= 3 ? "warning" : "info", text: days === 0 ? "Tu prueba gratuita termina hoy." : `Prueba gratuita: ${days} ${days === 1 ? "día restante" : "días restantes"} (plan ${access.plan_name}).` };
    }
    case "past_due":
      return { tone: "warning", text: "Hay un pago pendiente de la suscripción." };
    case "suspended":
      return { tone: "danger", text: "La cuenta está suspendida. Tus datos se conservan." };
    case "cancelled":
      return { tone: "danger", text: "La suscripción está cancelada. Tus datos se conservan." };
    default:
      return null;
  }
}
