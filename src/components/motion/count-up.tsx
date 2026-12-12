"use client";

import { useLayoutEffect, useRef } from "react";
import { animate } from "motion";
import { isHydrated, prefersReducedMotion } from "@/lib/motion";

const NUM = /^(\d{1,3}(?:\.\d{3})*|\d+)(\s?%)?$/;

/**
 * Número que sube hasta su valor al entrar a la pantalla (indicadores del panel).
 * Solo al navegar dentro de la app: en la primera carga se muestra directo.
 * El texto real siempre está en el DOM para lectores de pantalla.
 */
export function CountUp({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef<number | null>(null);

  useLayoutEffect(() => {
    // Se modifica el nodo de texto que maneja React (no se reemplaza), así
    // cualquier actualización posterior de React sigue funcionando.
    const node = ref.current?.firstChild;
    if (!node) return;
    const set = (t: string) => {
      node.nodeValue = t;
    };
    set(value);
    const m = NUM.exec(value.trim());
    if (!m) return;
    const target = Number(m[1].replace(/\./g, ""));
    // Si el valor cambia (al actualizar), anima desde el anterior, no desde cero.
    const from = prev.current ?? 0;
    prev.current = target;
    if (!isHydrated() || prefersReducedMotion() || !Number.isFinite(target) || target === from) return;
    const suffix = m[2] ?? "";
    const fmt = new Intl.NumberFormat("es-AR");
    set(`${fmt.format(from)}${suffix}`);
    const controls = animate(from, target, {
      duration: Math.min(0.5 + Math.abs(target - from) / 2000, 0.9),
      ease: [0.23, 1, 0.32, 1],
      onUpdate: (v) => {
        set(`${fmt.format(Math.round(v))}${suffix}`);
      },
      onComplete: () => set(value),
    });
    return () => {
      controls.stop();
      set(value);
    };
  }, [value]);

  return (
    <span ref={ref} className={className}>
      {value}
    </span>
  );
}
