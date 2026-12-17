import {
  BarChart3,
  Bell,
  Boxes,
  BrainCircuit,
  ClipboardList,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Truck,
  Vault,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { can, type Grant, type Permission } from "@/lib/auth/permissions";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Alcanza con uno de estos permisos para ver la sección. */
  anyOf: Permission[];
  badge?: "notifications";
}

/**
 * Menú lateral. Solo se muestran las secciones habilitadas y que el usuario
 * puede usar. Las secciones de las etapas siguientes se agregan acá cuando
 * su funcionalidad está implementada (nunca como botones decorativos).
 */
export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Operación",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, anyOf: ["dashboard:view"] },
      { href: "/pos", label: "Punto de venta", icon: ShoppingCart, anyOf: ["pos:sell"] },
      { href: "/sales", label: "Ventas", icon: ReceiptText, anyOf: ["pos:sell", "sales:view_all"] },
      { href: "/cash", label: "Caja", icon: Vault, anyOf: ["cash:operate", "cash:history"] },
    ],
  },
  {
    label: "Mercadería",
    items: [
      { href: "/products", label: "Productos", icon: Package, anyOf: ["products:view", "products:manage"] },
      { href: "/inventory", label: "Inventario", icon: Boxes, anyOf: ["products:view", "inventory:adjust"] },
      { href: "/purchases", label: "Compras", icon: ClipboardList, anyOf: ["purchases:manage", "finance:view"] },
      { href: "/suppliers", label: "Proveedores", icon: Truck, anyOf: ["suppliers:manage", "purchases:manage"] },
    ],
  },
  {
    label: "Administración",
    items: [
      { href: "/finance", label: "Finanzas", icon: Wallet, anyOf: ["finance:view"] },
    ],
  },
  {
    label: "Inteligencia",
    items: [
      { href: "/statistics", label: "Estadísticas", icon: BarChart3, anyOf: ["stats:view"] },
      { href: "/ai", label: "NEXUS AI", icon: BrainCircuit, anyOf: ["ai:use"] },
      { href: "/notifications", label: "Notificaciones", icon: Bell, anyOf: ["dashboard:view", "products:view", "cash:operate"], badge: "notifications" },
    ],
  },
  {
    label: "Sistema",
    items: [{ href: "/settings", label: "Configuración", icon: Settings, anyOf: ["settings:manage", "members:manage", "audit:view", "pos:sell"] }],
  },
];

/** Secciones implementadas. Las demás se habilitan al completar su etapa. */
export const READY_SECTIONS = new Set(["/dashboard", "/pos", "/sales", "/cash", "/products", "/inventory", "/purchases", "/suppliers", "/finance", "/statistics", "/ai", "/notifications", "/settings"]);

export function visibleNav(grant: Grant) {
  return NAV_GROUPS.map((g) => ({
    label: g.label,
    items: g.items.filter((i) => READY_SECTIONS.has(i.href) && i.anyOf.some((p) => can(grant, p))),
  })).filter((g) => g.items.length > 0);
}

