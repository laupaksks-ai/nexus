import {
  BarChart3,
  Boxes,
  HandCoins,
  MessageSquare,
  LayoutDashboard,
  Plus,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  UsersRound,
  Vault,
  Wallet,
  Workflow,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { PermissionSet } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Permiso (o cualquiera de varios) para ver el acceso. La página lo vuelve a exigir. */
  permission: PermissionSet;
}

/**
 * Menú principal. Solo figuran los módulos ya disponibles: no hay accesos a
 * pantallas inexistentes. Se completa a medida que avanza el roadmap.
 */
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Operación",
    items: [
      { href: "/dashboard", label: "Inicio", icon: LayoutDashboard, permission: "dashboard:read" },
      { href: "/repairs", label: "Reparaciones", icon: Wrench, permission: "repairs:read" },
      { href: "/customers", label: "Clientes", icon: UsersRound, permission: "customers:read" },
      { href: "/inventory", label: "Inventario", icon: Boxes, permission: "inventory:read" },
      { href: "/warranties", label: "Garantías", icon: ShieldCheck, permission: "warranties:read" },
    ],
  },
  {
    label: "Finanzas",
    items: [
      { href: "/finance/cash", label: "Caja", icon: Vault, permission: ["cash:operate", "finance:read"] },
      { href: "/finance/sales", label: "Ventas", icon: ShoppingBag, permission: ["payments:register", "finance:read"] },
      { href: "/finance/payments", label: "Cobros", icon: HandCoins, permission: ["payments:register", "finance:read"] },
      { href: "/finance/expenses", label: "Gastos", icon: Wallet, permission: ["expenses:write", "finance:read"] },
      { href: "/inventory/purchases", label: "Compras", icon: Receipt, permission: "inventory:read" },
      { href: "/finance", label: "Reportes", icon: BarChart3, permission: "reports:read" },
    ],
  },
  {
    label: "Comunicación",
    items: [
      { href: "/automations", label: "Automatizaciones", icon: Workflow, permission: "automations:manage" },
      { href: "/automations/messages", label: "Mensajes", icon: MessageSquare, permission: ["automations:manage", "messages:send"] },
    ],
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
  { href: "/repairs", label: "Taller", icon: Wrench, permission: "repairs:read" },
  { href: "/repairs/new", label: "Recibir", icon: Plus, permission: "repairs:write", primary: true },
  { href: "/customers", label: "Clientes", icon: UsersRound, permission: "customers:read" },
  { href: "/inventory", label: "Stock", icon: Boxes, permission: "inventory:read" },
];

export function isActive(pathname: string, href: string) {
  if (href === "/settings") return pathname === "/settings" || (pathname.startsWith("/settings/") && !pathname.startsWith("/settings/members"));
  if (href === "/finance") return pathname === "/finance";
  if (href === "/automations") return pathname === "/automations" || pathname.startsWith("/automations/templates");
  if (href === "/inventory") return pathname === "/inventory" || (pathname.startsWith("/inventory/") && !pathname.startsWith("/inventory/purchases"));
  if (href === "/repairs") return pathname === "/repairs" || (pathname.startsWith("/repairs/") && pathname !== "/repairs/new");
  return pathname === href || pathname.startsWith(`${href}/`);
}
