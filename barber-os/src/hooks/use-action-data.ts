"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { ActionResult } from "@/lib/errors";

/**
 * Carga datos con una server action cada vez que cambia `key` (null = no cargar).
 * `loading` se deriva de la clave para no disparar renders en cascada.
 */
export function useActionData<T>(key: string | null, load: () => Promise<ActionResult<T>>) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null } | null>(null);
  const run = useEffectEvent(load);
  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    run()
      .then((r) => !cancelled && setState({ key, data: r.ok ? r.data : null, error: r.ok ? null : r.error }))
      .catch(() => !cancelled && setState({ key, data: null, error: "No se pudo conectar. Revisá tu conexión." }));
    return () => {
      cancelled = true;
    };
  }, [key]);
  const current = state?.key === key ? state : null;
  return { data: current?.data ?? null, error: current?.error ?? null, loading: key !== null && current === null };
}
