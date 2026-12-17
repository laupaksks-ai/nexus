"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { togglePermissionAction } from "@/modules/organizations/actions";
import { cn } from "@/lib/utils";

export interface PermissionRow {
  key: string;
  label: string;
  module: string;
}

type Matrix = Record<"manager" | "employee", string[]>;

/** Matriz de permisos editable: cada cambio se guarda al instante (y queda auditado). */
export function PermissionsMatrix({ permissions, granted }: { permissions: PermissionRow[]; granted: Matrix }) {
  const [pending, start] = useTransition();
  const [state, setOptimistic] = useOptimistic(granted, (cur: Matrix, a: { role: keyof Matrix; key: string; on: boolean }) => ({
    ...cur,
    [a.role]: a.on ? [...cur[a.role], a.key] : cur[a.role].filter((k) => k !== a.key),
  }));

  function toggle(role: keyof Matrix, key: string, on: boolean) {
    start(async () => {
      setOptimistic({ role, key, on });
      const r = await togglePermissionAction(role, key, on);
      if (!r.ok) toast.error(r.error);
    });
  }

  const modules = [...new Set(permissions.map((p) => p.module))];
  return (
    <div className={cn("overflow-x-auto", pending && "cursor-progress")}>
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
            <th className="py-2 pr-4 font-medium">Permiso</th>
            <th className="w-28 py-2 text-center font-medium">Administrador</th>
            <th className="w-28 py-2 text-center font-medium">Encargado</th>
            <th className="w-28 py-2 text-center font-medium">Empleado</th>
          </tr>
        </thead>
        {modules.map((m) => (
          <tbody key={m}>
            <tr>
              <td colSpan={4} className="pb-1 pt-4 text-xs font-semibold uppercase tracking-[0.12em] text-primary">
                {m}
              </td>
            </tr>
            {permissions
              .filter((p) => p.module === m)
              .map((p) => (
                <tr key={p.key} className="border-b border-border/60">
                  <td className="py-2 pr-4">{p.label}</td>
                  <td className="text-center">
                    <input type="checkbox" checked disabled aria-label={`${p.label}: Administrador`} className="size-4 accent-[var(--primary)] opacity-60" />
                  </td>
                  {(["manager", "employee"] as const).map((role) => (
                    <td key={role} className="text-center">
                      <input
                        type="checkbox"
                        checked={state[role].includes(p.key)}
                        onChange={(e) => toggle(role, p.key, e.target.checked)}
                        aria-label={`${p.label}: ${role === "manager" ? "Encargado" : "Empleado"}`}
                        className="size-4 cursor-pointer accent-[var(--primary)]"
                      />
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
