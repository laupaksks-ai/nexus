"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { onOutboxChange, pendingCount } from "@/lib/offline/db";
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

/** Indicador de la cabecera: sin conexión y registros pendientes de sincronizar. */
export function ConnectivityIndicator() {
  const online = useOnline();
  const pending = usePendingCount();
  if (online && pending === 0) return null;
  return (
    <Link
      href="/field#pendientes"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        online ? "border-info/40 bg-info/10 text-info hover:bg-info/20" : "border-warning/40 bg-warning/10 text-warning hover:bg-warning/20",
      )}
      title={online ? "Hay registros guardados en este dispositivo pendientes de sincronizar" : "Sin conexión: los registros se guardan en este dispositivo"}
    >
      {online ? <RefreshCw className="size-3.5" /> : <CloudOff className="size-3.5" />}
      {online ? `${pending} por sincronizar` : pending > 0 ? `Sin conexión · ${pending} pendientes` : "Sin conexión"}
    </Link>
  );
}
