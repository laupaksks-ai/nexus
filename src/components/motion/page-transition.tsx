"use client";

import { ViewTransition, type ReactNode } from "react";
import { usePathname } from "next/navigation";

/**
 * Transición entre pantallas. Cambiar de ruta monta un contenedor nuevo
 * (clave = ruta), así la pantalla anterior sale y la nueva entra con la
 * animación `.vg-page` de globals.css. Los cambios de filtros (?query)
 * no cambian la ruta y por eso no animan.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ViewTransition key={pathname} enter="vg-page" exit="vg-page" default="none">
      <div className="vg-page">{children}</div>
    </ViewTransition>
  );
}
