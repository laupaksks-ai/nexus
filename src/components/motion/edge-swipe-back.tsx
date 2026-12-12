"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { haptic } from "@/lib/motion";

const EDGE = 22;
const TRIGGER = 80;

/**
 * Deslizar desde el borde izquierdo para volver (como en iOS), solo en la app
 * instalada: ahí el sistema no ofrece ese gesto. En Safari ya existe y no se duplica.
 */
export function EdgeSwipeBack() {
  const router = useRouter();
  const ind = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ind.current;
    if (!el) return;
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    if (!standalone) return;

    let startX = 0;
    let startY = 0;
    let startT = 0;
    let dx = 0;
    let state: "idle" | "maybe" | "drag" = "idle";

    const paint = (x: number, animate: boolean) => {
      const p = Math.min(x / TRIGGER, 1);
      el.style.transition = animate ? "transform 260ms cubic-bezier(0.23,1,0.32,1), opacity 200ms ease" : "none";
      el.style.transform = `translate3d(${Math.min(x * 0.55, 64) - 44}px, -50%, 0) scale(${0.75 + p * 0.25})`;
      el.style.opacity = x > 6 ? String(0.35 + p * 0.65) : "0";
      el.dataset.ready = p >= 1 ? "1" : "";
    };

    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (e.touches.length !== 1 || t.clientX > EDGE || document.body.hasAttribute("data-scroll-locked") || window.history.length < 2) return;
      startX = t.clientX;
      startY = t.clientY;
      startT = performance.now();
      dx = 0;
      state = "maybe";
    };
    const onMove = (e: TouchEvent) => {
      if (state === "idle") return;
      const t = e.touches[0];
      const mx = t.clientX - startX;
      const my = t.clientY - startY;
      if (state === "maybe") {
        if (Math.hypot(mx, my) < 8) return;
        if (Math.abs(my) > Math.abs(mx) || mx < 0) {
          state = "idle";
          return;
        }
        state = "drag";
      }
      dx = Math.max(mx, 0);
      paint(dx, false);
    };
    const onEnd = () => {
      if (state !== "drag") {
        state = "idle";
        return;
      }
      state = "idle";
      const velocity = dx / Math.max(performance.now() - startT, 1);
      paint(0, true);
      if (dx > TRIGGER || (dx > 30 && velocity > 0.5)) {
        haptic();
        router.back();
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

  return (
    <div
      ref={ind}
      aria-hidden
      className="group pointer-events-none fixed left-0 top-1/2 z-[60] flex size-10 items-center justify-center rounded-full border border-border bg-popover text-muted-foreground opacity-0 shadow-lg data-[ready=1]:border-primary/50 data-[ready=1]:text-primary lg:hidden print:hidden"
      style={{ transform: "translate3d(-44px, -50%, 0)" }}
    >
      <ChevronLeft className="size-5" />
    </div>
  );
}
