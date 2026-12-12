"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

const SHOW_DELAY = 140; // si la pantalla llega antes, la barra ni aparece
const SAFETY = 10_000;

/**
 * Barra fina de progreso arriba de todo mientras carga una pantalla nueva
 * (como en Instagram o YouTube web). Solo usa transform/opacity y no
 * provoca renders de React: maneja el DOM directamente.
 */
function NavProgressInner() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const bar = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const running = useRef(false);

  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  // Fin de la navegación: la ruta o la búsqueda cambiaron.
  useEffect(() => {
    const el = bar.current;
    if (!el || !running.current) return;
    running.current = false;
    clear();
    if (el.style.opacity === "1") {
      el.style.transition = "transform 200ms cubic-bezier(0.23,1,0.32,1), opacity 260ms ease 160ms";
      el.style.transform = "scaleX(1)";
      el.style.opacity = "0";
    } else {
      el.style.transition = "none";
      el.style.transform = "scaleX(0)";
    }
  }, [pathname, search]);

  useEffect(() => {
    const el = bar.current;
    if (!el) return;

    const start = () => {
      clear();
      running.current = true;
      timers.current.push(
        window.setTimeout(() => {
          if (!running.current) return;
          el.style.transition = "none";
          el.style.transform = "scaleX(0)";
          el.style.opacity = "1";
          void el.offsetWidth; // aplica el estado inicial antes de animar
          el.style.transition = "transform 300ms cubic-bezier(0.23,1,0.32,1)";
          el.style.transform = "scaleX(0.3)";
          timers.current.push(
            window.setTimeout(() => {
              el.style.transition = "transform 6s cubic-bezier(0.1,0.6,0.2,1)";
              el.style.transform = "scaleX(0.88)";
            }, 320),
          );
        }, SHOW_DELAY),
        window.setTimeout(() => {
          running.current = false;
          el.style.transition = "opacity 200ms ease";
          el.style.opacity = "0";
        }, SAFETY),
      );
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/q/")) return;
      start();
    };

    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      clear();
    };
  }, []);

  return (
    <div
      ref={bar}
      aria-hidden
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[150] h-0.5 origin-left bg-primary opacity-0 shadow-[0_0_10px_var(--primary)] print:hidden"
      style={{ transform: "scaleX(0)" }}
    />
  );
}

export function NavProgress() {
  return (
    <Suspense fallback={null}>
      <NavProgressInner />
    </Suspense>
  );
}
