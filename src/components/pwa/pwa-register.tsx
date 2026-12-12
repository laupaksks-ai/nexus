"use client";

import { useEffect } from "react";
import { syncOutbox } from "@/lib/offline/sync";

/**
 * Registra el service worker (solo en producción) y sincroniza los registros
 * pendientes cuando vuelve la conexión.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then(() => warmCache())
        .catch((e) => console.warn("[vetguard] service worker no registrado", e));
    }
    const onOnline = () => void syncOutbox().catch(() => undefined);
    window.addEventListener("online", onOnline);
    if (navigator.onLine) onOnline();
    return () => window.removeEventListener("online", onOnline);
  }, []);
  return null;
}

/** Pide al service worker que guarde los recursos de la página actual. */
function warmCache() {
  const urls = performance
    .getEntriesByType("resource")
    .map((e) => e.name)
    .filter((u) => u.startsWith(location.origin) && (u.includes("/_next/static/") || /\.(css|js|woff2|svg|png)$/.test(u)));
  navigator.serviceWorker.ready.then((reg) => reg.active?.postMessage({ type: "CACHE_URLS", urls }));
}
