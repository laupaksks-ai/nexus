"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isActive, NAV_GROUPS } from "@/components/layout/nav-items";
import { cn } from "@/lib/utils";

/** Menú lateral. `allowed` son los href que el rol del usuario puede ver (calculado en el servidor). */
export function SidebarNav({ allowed, onNavigate }: { allowed: string[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="grid gap-5" aria-label="Navegación principal">
      {NAV_GROUPS.map((group) => {
        const items = group.items.filter((i) => allowed.includes(i.href));
        if (items.length === 0) return null;
        return (
          <div key={group.label} className="grid gap-0.5">
            <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">{group.label}</p>
            {items.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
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
                  <Icon className={cn("size-4 shrink-0 transition-colors", active ? "text-brand" : "group-hover:text-foreground")} />
                  <span className="truncate">{label}</span>
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}
