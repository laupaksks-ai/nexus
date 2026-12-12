"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ClipboardPlus, LayoutDashboard, PawPrint, ScanLine, WifiOff } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/dashboard", label: "Panel", icon: LayoutDashboard },
  { href: "/animals", label: "Animales", icon: PawPrint },
  { href: "/inspections/new", label: "Inspección", icon: ClipboardPlus, primary: true },
  { href: "/scan", label: "Escanear", icon: ScanLine },
  { href: "/field", label: "Campo", icon: WifiOff },
];

function activeIndex(pathname: string) {
  return ITEMS.findIndex(({ href }) => pathname === href || (href !== "/inspections/new" && pathname.startsWith(`${href}/`)));
}

/**
 * Barra inferior para el trabajo de campo con una mano (solo móvil).
 * El indicador se mueve apenas se toca (sin esperar a que cargue la pantalla),
 * como en las apps nativas.
 */
export function BottomNav() {
  const pathname = usePathname();
  // Toque pendiente: vale solo mientras seguimos en la ruta desde la que se tocó.
  const [pending, setPending] = useState<{ index: number; from: string } | null>(null);
  const current = activeIndex(pathname);
  const active = pending && pending.from === pathname ? pending.index : current;

  return (
    <nav
      aria-label="Accesos rápidos"
      style={{ viewTransitionName: "app-bottom-nav" }}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden print:hidden"
    >
      <ul className="relative mx-auto grid max-w-md grid-cols-5">
        {/* Indicador deslizante */}
        <li
          aria-hidden
          className={cn(
            "pointer-events-none absolute top-0 left-0 flex w-1/5 justify-center transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.23,1,0.32,1)]",
            active < 0 && "opacity-0",
          )}
          style={{ transform: `translateX(${Math.max(active, 0) * 100}%)` }}
        >
          <span className="h-0.5 w-8 rounded-full bg-primary shadow-[0_0_12px_var(--primary)]" />
        </li>
        {ITEMS.map(({ href, label, icon: Icon, primary }, index) => {
          const isActive = index === active;
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={index === current ? "page" : undefined}
                onClick={() => {
                  if (index !== current) setPending({ index, from: pathname });
                }}
                className={cn(
                  "group flex flex-col items-center gap-1 py-2 text-[11px] text-muted-foreground transition-colors duration-200",
                  isActive && "text-primary",
                )}
              >
                <span
                  className={cn(
                    "flex size-8 items-center justify-center rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-active:scale-[0.86]",
                    primary && "bg-primary text-primary-foreground shadow-[0_6px_20px_-6px_var(--primary)]",
                    isActive && !primary && "scale-110",
                  )}
                >
                  <Icon className={cn("size-[18px] transition-[stroke-width] duration-200", isActive && "stroke-[2.4]")} />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
