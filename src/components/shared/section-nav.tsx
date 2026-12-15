"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/** Pestañas de una sección. La primera es la raíz: solo se marca en su ruta exacta. */
export function SectionNav({ items, label }: { items: { href: string; label: string }[]; label: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label={label} className="-mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-border px-1 scrollbar-thin">
      {items.map((i) => {
        const active = i.href === items[0]?.href ? pathname === i.href : pathname.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative shrink-0 px-3 pb-3 pt-1 text-sm text-muted-foreground transition-colors hover:text-foreground",
              active && "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
