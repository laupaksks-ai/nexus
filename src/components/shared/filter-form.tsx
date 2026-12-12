"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Formulario GET de filtros: funciona sin JavaScript (botón Aplicar) y, con
 * JavaScript, aplica al cambiar un desplegable. Siempre vuelve a la página 1.
 */
export function FilterForm({ action, children, className }: { action: string; children: ReactNode; className?: string }) {
  const router = useRouter();
  const go = (form: HTMLFormElement) => {
    const sp = new URLSearchParams();
    for (const [k, v] of new FormData(form).entries()) if (typeof v === "string" && v.trim()) sp.set(k, v.trim());
    router.push(`${action}${sp.size ? `?${sp}` : ""}`);
  };
  return (
    <form
      action={action}
      method="get"
      role="search"
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        go(e.currentTarget);
      }}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.tagName === "SELECT" || t.type === "checkbox") go(e.currentTarget);
      }}
    >
      {children}
    </form>
  );
}
