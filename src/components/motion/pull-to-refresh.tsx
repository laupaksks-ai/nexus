"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

const THRESHOLD = 72;
const MAX = 120;

/**
 * Deslizar hacia abajo para actualizar (como Instagram), en el celular.
 * Mientras se tira, el indicador sigue el dedo con resistencia; al soltar
 * pasado el umbral, vuelve a pedir los datos de la pantalla actual.
 */
export function PullToRefresh() {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [holding, setHolding] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const icon = useRef<HTMLSpanElement>(null);
  const state = useRef({ startY: 0, startX: 0, pull: 0, active: false });
  const busy = refreshing || holding;
  const busyRef = useRef(false);

  useEffect(() => {
    const el = wrap.current;
    const ic = icon.current;
    if (!el || !ic) return;
    const s = state.current;

    const paint = (pull: number, animate: boolean) => {
      const p = Math.min(pull / THRESHOLD, 1);
      el.style.transition = animate ? "transform 320ms cubic-bezier(0.23,1,0.32,1), opacity 200ms ease" : "none";
      el.style.transform = `translate3d(-50%, ${pull - 56}px, 0) scale(${0.7 + p * 0.3})`;
      el.style.opacity = pull > 4 ? String(Math.min(p * 1.4, 1)) : "0";
      ic.style.transform = `rotate(${p * 280}deg)`;
    };

    const blocked = (target: EventTarget | null) =>
      document.body.hasAttribute("data-scroll-locked") ||
      (target instanceof Element && Boolean(target.closest("[data-no-pull], input, textarea, select, [role=dialog], .leaflet-container")));

    const onStart = (e: TouchEvent) => {
      if (busyRef.current || e.touches.length !== 1 || window.scrollY > 0 || blocked(e.target)) return;
      s.startY = e.touches[0].clientY;
      s.startX = e.touches[0].clientX;
      s.pull = 0;
      s.active = true;
    };
    const onMove = (e: TouchEvent) => {
      if (!s.active) return;
      const dy = e.touches[0].clientY - s.startY;
      const dx = Math.abs(e.touches[0].clientX - s.startX);
      if (window.scrollY > 0 || (dy < 10 && dx > dy)) {
        s.active = false;
        paint(0, true);
        return;
      }
      // Resistencia: cuanto más se tira, menos se mueve.
      s.pull = dy <= 0 ? 0 : MAX * (1 - Math.exp(-dy / (MAX * 1.6)));
      paint(s.pull, false);
    };
    const onEnd = () => {
      if (!s.active) return;
      s.active = false;
      if (s.pull >= THRESHOLD * 0.92) {
        paint(THRESHOLD, true);
        setHolding(true);
        startRefresh(() => router.refresh());
        // Mínimo visible para que el gesto se sienta confirmado.
        window.setTimeout(() => setHolding(false), 650);
      } else {
        paint(0, true);
      }
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: true });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  // Al terminar de actualizar, el indicador vuelve a su lugar.
  useEffect(() => {
    busyRef.current = busy;
    const el = wrap.current;
    if (!busy && el && el.style.opacity !== "" && el.style.opacity !== "0") {
      el.style.transition = "transform 320ms cubic-bezier(0.23,1,0.32,1), opacity 200ms ease";
      el.style.transform = "translate3d(-50%, -56px, 0) scale(0.7)";
      el.style.opacity = "0";
    }
  }, [busy]);

  return (
    <div
      ref={wrap}
      aria-hidden
      className="pointer-events-none fixed left-1/2 top-[calc(3.5rem+env(safe-area-inset-top))] z-20 opacity-0 lg:hidden print:hidden"
      style={{ transform: "translate3d(-50%, -56px, 0) scale(0.7)" }}
    >
      <span className="flex size-10 items-center justify-center rounded-full border border-border bg-popover shadow-lg">
        <span ref={icon} className="flex">
          <RefreshCw className={cn("size-[18px] text-primary", busy && "animate-spin")} />
        </span>
      </span>
    </div>
  );
}
