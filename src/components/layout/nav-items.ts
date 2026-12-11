import {
  BarChart3,
  Bell,
  BookOpenCheck,
  BrainCircuit,
  CalendarDays,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Map,
  PawPrint,
  ScanLine,
  Settings,
  Siren,
  Tractor,
  WifiOff,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: "alerts";
}

export const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "Operación",
    items: [
      { href: "/dashboard", label: "Panel principal", icon: LayoutDashboard },
      { href: "/animals", label: "Animales", icon: PawPrint },
      { href: "/inspections", label: "Inspecciones", icon: ClipboardCheck },
      { href: "/incidents", label: "Casos sanitarios", icon: Siren },
      { href: "/alerts", label: "Alertas", icon: Bell, badge: "alerts" },
      { href: "/calendar", label: "Calendario sanitario", icon: CalendarDays },
    ],
  },
  {
    label: "Inteligencia",
    items: [
      { href: "/intelligence", label: "VETGUARD Intelligence", icon: BrainCircuit },
      { href: "/statistics", label: "Estadísticas y tendencias", icon: BarChart3 },
      { href: "/map", label: "Mapa sanitario", icon: Map },
    ],
  },
  {
    label: "Recursos",
    items: [
      { href: "/establishments", label: "Establecimientos", icon: Tractor },
      { href: "/biosecurity", label: "Bioseguridad", icon: BookOpenCheck },
      { href: "/reports", label: "Informes", icon: FileText },
    ],
  },
  {
    label: "Campo",
    items: [
      { href: "/field", label: "Modo campo (sin conexión)", icon: WifiOff },
      { href: "/scan", label: "Escanear QR o caravana", icon: ScanLine },
      { href: "/settings", label: "Configuración", icon: Settings },
    ],
  },
];
