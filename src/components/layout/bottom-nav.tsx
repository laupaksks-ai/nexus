"use client";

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

/** Barra inferior para el trabajo de campo con una mano (solo móvil). */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Accesos rápidos"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden print:hidden"
    >
      <ul className="mx-auto grid max-w-md grid-cols-5">
        {ITEMS.map(({ href, label, icon: Icon, primary }) => {
          const active = pathname === href || (href !== "/inspections/new" && pathname.startsWith(`${href}/`));
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn("flex flex-col items-center gap-1 py-2 text-[11px] text-muted-foreground transition-colors", active && "text-primary")}
              >
                <span className={cn("flex size-8 items-center justify-center rounded-full", primary && "bg-primary text-primary-foreground shadow-[0_6px_20px_-6px_var(--primary)]")}>
                  <Icon className="size-[18px]" />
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
