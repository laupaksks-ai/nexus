"use client";

import { useEffect, type ReactNode } from "react";
import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { markHydrated } from "@/lib/motion";

/**
 * Motion con carga mínima (LazyMotion + domAnimation, ~15 KB) y respeto
 * automático de "reducir movimiento" del sistema.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    markHydrated();
  }, []);
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
