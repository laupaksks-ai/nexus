import {
  BrainCircuit,
  FileText,
  LayoutDashboard,
  Lightbulb,
  Package,
  Settings,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Inicio", icon: LayoutDashboard },
  { href: "/ai", label: "Inteligencia artificial", icon: BrainCircuit },
  { href: "/finance", label: "Finanzas", icon: Wallet },
  { href: "/sales", label: "Ventas", icon: ShoppingCart },
  { href: "/customers", label: "Clientes", icon: Users },
  { href: "/inventory", label: "Inventario", icon: Package },
  { href: "/opportunities", label: "Oportunidades", icon: Lightbulb },
  { href: "/predictions", label: "Predicciones", icon: TrendingUp },
  { href: "/reports", label: "Informes", icon: FileText },
  { href: "/settings", label: "Configuración", icon: Settings },
];
