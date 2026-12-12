"use client";

import * as React from "react";
import { Dialog as SheetPrimitive } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

const Sheet = SheetPrimitive.Root;
const SheetTrigger = SheetPrimitive.Trigger;
const SheetClose = SheetPrimitive.Close;

/**
 * Deslizar la hoja hacia su borde para cerrarla (como en las apps nativas).
 * Sigue al dedo con transform directo (sin renders) y cierra por distancia
 * o por velocidad: un gesto rápido alcanza.
 */
function useSwipeToClose(side: "left" | "right", close: () => void) {
  // Ref con limpieza (React 19): el contenido se monta recién al abrir la hoja.
  return React.useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const dir = side === "left" ? -1 : 1;
    let startX = 0;
    let startY = 0;
    let startT = 0;
    let dx = 0;
    let tracking = false;
    let locked: "x" | "y" | null = null;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startT = performance.now();
      dx = 0;
      tracking = true;
      locked = null;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const mx = e.touches[0].clientX - startX;
      const my = e.touches[0].clientY - startY;
      if (!locked && Math.hypot(mx, my) > 8) locked = Math.abs(mx) > Math.abs(my) ? "x" : "y";
      if (locked !== "x") return;
      // Hacia el borde se mueve libre; hacia adentro, con resistencia.
      dx = mx * dir > 0 ? mx : mx * 0.15;
      el.style.transition = "none";
      el.style.animation = "none";
      el.style.transform = `translate3d(${dx}px,0,0)`;
    };
    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (locked !== "x") return;
      const velocity = Math.abs(dx) / Math.max(performance.now() - startT, 1);
      const towardEdge = dx * dir > 0;
      if (towardEdge && (Math.abs(dx) > el.offsetWidth * 0.35 || velocity > 0.45)) {
        el.style.transition = "transform 220ms cubic-bezier(0.32,0.72,0,1)";
        el.style.transform = `translate3d(${dir * 100}%,0,0)`;
        window.setTimeout(close, 200);
      } else {
        el.style.transition = "transform 320ms cubic-bezier(0.32,0.72,0,1)";
        el.style.transform = "translate3d(0,0,0)";
      }
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: true });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [side, close]);
}

function SheetContent({ className, children, side = "left", ...props }: React.ComponentProps<typeof SheetPrimitive.Content> & { side?: "left" | "right" }) {
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const close = React.useCallback(() => closeRef.current?.click(), []);
  const swipeRef = useSwipeToClose(side, close);
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
      <SheetPrimitive.Content
        ref={swipeRef}
        className={cn(
          "fixed inset-y-0 z-50 flex h-full w-72 max-w-[85vw] touch-pan-y flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] border-border bg-sidebar shadow-2xl outline-none will-change-transform",
          side === "left"
            ? "left-0 border-r data-[state=open]:animate-sheet-in-left data-[state=closed]:animate-sheet-out-left"
            : "right-0 border-l data-[state=open]:animate-sheet-in-right data-[state=closed]:animate-sheet-out-right",
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close
          ref={closeRef}
          className="pressable absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top))] cursor-pointer rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
          <span className="sr-only">Cerrar</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

const SheetTitle = SheetPrimitive.Title;

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetTitle };
