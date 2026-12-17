"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Cloud, CloudOff } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { popVariants } from "@/lib/motion";
import { cn } from "@/lib/utils";

function subscribe(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

/**
 * Indicador de la cabecera: sin conexión (las ventas necesitan conexión para
 * mantener stock y caja consistentes) y, al volver la señal, un "Conectado" breve.
 */
export function ConnectivityIndicator() {
  const online = useOnline();
  const [backOnline, setBackOnline] = useState(false);

  useEffect(() => {
    let t = 0;
    const onOnline = () => {
      setBackOnline(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setBackOnline(false), 2200);
    };
    const onOffline = () => {
      window.clearTimeout(t);
      setBackOnline(false);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const state = !online ? "offline" : backOnline ? "back" : null;
  const tone = state === "offline" ? "border-warning/40 bg-warning/10 text-warning" : "border-primary/40 bg-primary/10 text-primary";

  return (
    <AnimatePresence initial={false}>
      {state ? (
        <m.span key="conn" variants={popVariants} initial="initial" animate="animate" exit="exit" className="inline-flex">
          <span
            className={cn("pressable inline-flex items-center gap-1.5 overflow-hidden rounded-full border px-2.5 py-1 text-xs font-medium transition-colors duration-300", tone)}
            role="status"
            title={state === "offline" ? "Sin conexión: no se pueden registrar ventas hasta que vuelva la señal" : "Conexión restablecida"}
          >
            <AnimatePresence initial={false} mode="popLayout">
              <m.span key={state} variants={popVariants} initial="initial" animate="animate" exit="exit" className="inline-flex items-center gap-1.5">
                {state === "offline" ? <CloudOff className="size-3.5" /> : <Cloud className="size-3.5" />}
                <span className="whitespace-nowrap">{state === "offline" ? "Sin conexión" : "Conectado"}</span>
              </m.span>
            </AnimatePresence>
          </span>
        </m.span>
      ) : null}
    </AnimatePresence>
  );
}
