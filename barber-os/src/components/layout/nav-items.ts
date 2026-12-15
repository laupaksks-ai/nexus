import { LayoutDashboard, Settings, type LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  permission?: Permission;
}

/**
 * Solo módulos construidos y probados. Cada fase agrega sus entradas aquí
 * (Agenda, Clientes, Equipo, Servicios → fase 2; Caja/Finanzas → fase 3…).
 */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Panel", icon: LayoutDashboard, permission: "dashboard:view" },
  { href: "/settings", label: "Configuración", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
