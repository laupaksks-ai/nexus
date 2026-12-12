"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Encabezado que se esconde al bajar y vuelve al subir (como Instagram),
 * para dejar más pantalla al contenido en el celular. En escritorio queda fijo.
 */
export function ScrollHeader({ className, ...props }: ComponentProps<"header">) {
  const [hidden, setHidden] = useState(false);
  const last = useRef(0);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const y = Math.max(window.scrollY, 0);
        const delta = y - last.current;
        if (y < 64) setHidden(false);
        else if (delta > 8) setHidden(true);
        else if (delta < -8) setHidden(false);
        if (Math.abs(delta) > 8 || y < 64) last.current = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <header
      data-hidden={hidden || undefined}
      className={cn(
        "transition-transform duration-300 ease-[cubic-bezier(0.23,1,0.32,1)] data-[hidden]:translate-y-[calc(-100%+env(safe-area-inset-top))] lg:data-[hidden]:translate-y-0",
        className,
      )}
      {...props}
    />
  );
}
