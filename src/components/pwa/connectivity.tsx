"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Cloud, CloudOff, RefreshCw } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { onOutboxChange, pendingCount } from "@/lib/offline/db";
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

export function usePendingCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () =>
      pendingCount()
        .then((n) => alive && setCount(n))
        .catch(() => undefined);
    load();
    const off = onOutboxChange(load);
    return () => {
      alive = false;
      off();
    };
  }, []);
  return count;
}

/**
 * Indicador de la cabecera: sin conexión, registros pendientes y, al volver
 * la señal, un "Conectado" breve. Cambia de estado con transiciones suaves.
 */
export function ConnectivityIndicator() {
  const online = useOnline();
  const pending = usePendingCount();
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

  const state = !online ? "offline" : pending > 0 ? "pending" : backOnline ? "back" : null;
  const tone =
    state === "offline"
      ? "border-warning/40 bg-warning/10 text-warning"
      : state === "pending"
        ? "border-info/40 bg-info/10 text-info"
        : "border-primary/40 bg-primary/10 text-primary";

  return (
    <AnimatePresence initial={false}>
      {state ? (
        <m.span key="conn" variants={popVariants} initial="initial" animate="animate" exit="exit" className="inline-flex">
          <Link
            href="/field#pendientes"
            className={cn("pressable inline-flex items-center gap-1.5 overflow-hidden rounded-full border px-2.5 py-1 text-xs font-medium transition-colors duration-300", tone)}
            title={
              state === "offline"
                ? "Sin conexión: los registros se guardan en este dispositivo"
                : state === "pending"
                  ? "Hay registros guardados en este dispositivo pendientes de sincronizar"
                  : "Conexión restablecida"
            }
          >
            <AnimatePresence initial={false} mode="popLayout">
              <m.span key={state} variants={popVariants} initial="initial" animate="animate" exit="exit" className="inline-flex items-center gap-1.5">
                {state === "offline" ? <CloudOff className="size-3.5" /> : state === "pending" ? <RefreshCw className="size-3.5" /> : <Cloud className="size-3.5" />}
                <span className="whitespace-nowrap">
                  {state === "offline" ? (pending > 0 ? `Sin conexión · ${pending}` : "Sin conexión") : state === "pending" ? `${pending} por sincronizar` : "Conectado"}
                </span>
              </m.span>
            </AnimatePresence>
          </Link>
        </m.span>
      ) : null}
    </AnimatePresence>
  );
}
