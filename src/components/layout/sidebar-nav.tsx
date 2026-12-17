"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS } from "@/components/layout/nav-items";
import { cn } from "@/lib/utils";

/** `allowed`: secciones que el servidor habilitó para este usuario (permisos). */
export function SidebarNav({ allowed, onNavigate, notificationCount = 0 }: { allowed: string[]; onNavigate?: () => void; notificationCount?: number }) {
  const pathname = usePathname();
  const set = new Set(allowed);
  const groups = NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => set.has(i.href)) })).filter((g) => g.items.length > 0);
  return (
    <nav className="grid gap-5" aria-label="Navegación principal">
      {groups.map((group) => (
        <div key={group.label} className="grid gap-0.5">
          <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">{group.label}</p>
          {group.items.map(({ href, label, icon: Icon, badge }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-all duration-150 hover:bg-accent/60 hover:text-foreground",
                  active && "bg-accent text-foreground",
                )}
              >
                {active ? <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary" /> : null}
                <Icon className={cn("size-4 shrink-0 transition-colors", active ? "text-primary" : "group-hover:text-foreground")} />
                <span className="truncate">{label}</span>
                {badge === "notifications" && notificationCount > 0 ? (
                  <span className="ml-auto rounded-full bg-warning/15 px-1.5 text-[11px] font-medium text-warning tabular">{notificationCount > 99 ? "99+" : notificationCount}</span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
