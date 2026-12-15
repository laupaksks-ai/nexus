import { CalendarDays, LayoutDashboard, Scissors, Settings, UserRound, Users, type LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  /** Etiqueta corta para la barra inferior del celular. */
  short?: string;
  icon: LucideIcon;
  permission?: Permission;
}

/**
 * Solo módulos construidos y probados. Cada fase agrega sus entradas aquí
 * (Caja/Finanzas → fase 3…).
 */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Panel", icon: LayoutDashboard, permission: "dashboard:view" },
  { href: "/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/customers", label: "Clientes", icon: UserRound },
  { href: "/services", label: "Servicios", icon: Scissors },
  { href: "/team", label: "Equipo", icon: Users },
  { href: "/settings", label: "Configuración", short: "Ajustes", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
