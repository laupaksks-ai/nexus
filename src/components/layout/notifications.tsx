"use client";

import Link from "next/link";
import { Bell, ChevronRight } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface NotificationItem {
  id: string;
  title: string;
  detail: string | null;
  severity: "critical" | "warning" | "info";
  href: string;
}

const DOT = { critical: "bg-destructive", warning: "bg-warning", info: "bg-info" } as const;

/** Centro de notificaciones del encabezado: alertas abiertas, las más graves primero. */
export function Notifications({ total, items, critical }: { total: number; items: NotificationItem[]; critical: number }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="pressable relative inline-flex size-9 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Notificaciones: ${total} abiertas`}
      >
        <Bell className={cn("size-[18px]", critical > 0 && "vg-bell-ring")} />
        {total > 0 ? (
          <span
            className={cn(
              "absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular",
              critical > 0 ? "vg-live bg-destructive-solid text-white" : "bg-primary text-primary-foreground",
            )}
          >
            {total > 99 ? "99+" : total}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(92vw,380px)] p-0">
        <DropdownMenuLabel className="flex items-center justify-between px-4 py-3">
          <span className="text-sm font-medium text-foreground">Notificaciones</span>
          <span className="text-xs">{total} abiertas</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="my-0" />
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Todo en orden: no hay alertas pendientes.</p>
        ) : (
          <ul className="max-h-[60vh] overflow-y-auto py-1">
            {items.slice(0, 8).map((n) => (
              <li key={n.id}>
                <Link href={n.href} className="flex items-start gap-3 px-4 py-2.5 hover:bg-accent/60">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[n.severity])} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{n.title}</span>
                    {n.detail ? <span className="block truncate text-xs text-muted-foreground">{n.detail}</span> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <DropdownMenuSeparator className="my-0" />
        <Link href="/notifications" className="flex items-center justify-between px-4 py-3 text-sm text-primary hover:bg-accent/60">
          Ver todas
          <ChevronRight className="size-4" />
        </Link>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
