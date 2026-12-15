/**
 * Sistema de movimiento de NEXUS REPAIR: una sola fuente de curvas, duraciones y
 * resortes para que toda la app se mueva igual. Mismos valores que las
 * variables CSS de globals.css (--ease-out, --ease-in-out, --ease-drawer).
 *
 * Reglas: solo transform y opacity; entradas ease-out; salidas más rápidas
 * que las entradas; nada que bloquee una tarea.
 */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

export const DURATION = {
  press: 0.16,
  fast: 0.18,
  base: 0.26,
  slow: 0.42,
  exit: 0.15,
} as const;

/** Resorte suave, sin rebote visible: para elementos que cambian de estado. */
export const SPRING_SOFT = { type: "spring", duration: 0.45, bounce: 0.12 } as const;
/** Resorte para soltar un gesto (hojas, deslizar para volver). */
export const SPRING_GESTURE = { type: "spring", duration: 0.5, bounce: 0.18 } as const;

/** Variantes reutilizables. */
export const popVariants = {
  initial: { opacity: 0, scale: 0.9 },
  animate: { opacity: 1, scale: 1, transition: { duration: DURATION.fast, ease: EASE_OUT } },
  exit: { opacity: 0, scale: 0.92, transition: { duration: DURATION.exit, ease: EASE_OUT } },
} as const;

export const fadeUpVariants = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: DURATION.base, ease: EASE_OUT } },
  exit: { opacity: 0, y: -4, transition: { duration: DURATION.exit, ease: EASE_OUT } },
} as const;

/* -------------------------------------------------------------------------- */
/* Hidratación: algunas animaciones (contadores) solo tienen sentido al navegar */
/* dentro de la app; en la primera carga el HTML ya se pintó con el valor final. */
/* -------------------------------------------------------------------------- */
let hydrated = false;
export const markHydrated = () => {
  hydrated = true;
};
export const isHydrated = () => hydrated;

export function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Vibración corta en Android (iOS la ignora). Solo para confirmar gestos. */
export function haptic(ms = 8) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* sin soporte */
  }
}
