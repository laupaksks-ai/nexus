"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "@/components/layout/nav-items";
import { cn } from "@/lib/utils";

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="grid gap-0.5" aria-label="Navegación principal">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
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
            {active ? <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-gradient-to-b from-primary to-info" /> : null}
            <Icon className={cn("size-4 shrink-0 transition-colors", active ? "text-primary" : "group-hover:text-foreground")} />
            <span className="truncate">{label}</span>
            {href === "/ai" ? <span className="ml-auto size-1.5 rounded-full bg-primary animate-pulse-glow" /> : null}
          </Link>
        );
      })}
    </nav>
  );
}
