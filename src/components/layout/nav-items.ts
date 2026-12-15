import { LayoutDashboard, Settings, Users, type LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Permiso necesario para ver el acceso (la página lo vuelve a exigir). */
  permission: Permission;
}

/**
 * Menú principal. Solo figuran los módulos ya disponibles: no hay accesos a
 * pantallas inexistentes. Se completa a medida que avanza el roadmap.
 */
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Operación",
    items: [{ href: "/dashboard", label: "Inicio", icon: LayoutDashboard, permission: "dashboard:read" }],
  },
  {
    label: "Administración",
    items: [
      { href: "/settings/members", label: "Empleados", icon: Users, permission: "dashboard:read" },
      { href: "/settings", label: "Configuración", icon: Settings, permission: "dashboard:read" },
    ],
  },
];

/** Accesos de la barra inferior en el celular (máximo 5). */
export const BOTTOM_NAV: (NavItem & { primary?: boolean })[] = [
  { href: "/dashboard", label: "Inicio", icon: LayoutDashboard, permission: "dashboard:read" },
  { href: "/settings/members", label: "Equipo", icon: Users, permission: "dashboard:read" },
  { href: "/settings", label: "Ajustes", icon: Settings, permission: "dashboard:read" },
];

export function isActive(pathname: string, href: string) {
  if (href === "/settings") return pathname === "/settings" || (pathname.startsWith("/settings/") && !pathname.startsWith("/settings/members"));
  return pathname === href || pathname.startsWith(`${href}/`);
}
