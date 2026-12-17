/**
 * Permisos de KIOSKO NEXUS. Refleja la tabla public.permissions y la función
 * public.has_permission() (supabase/migrations/20261217000001_core.sql): la base
 * de datos es la autoridad final (RLS y funciones de negocio); este módulo
 * decide qué muestra la interfaz y hace un primer control en el servidor.
 *
 * Los permisos del Encargado son configurables por comercio
 * (Configuración → Permisos). El Administrador siempre tiene todos.
 */
export const ROLES = ["admin", "manager"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrador",
  manager: "Encargado",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: "Acceso completo: usuarios, permisos, configuración, finanzas y auditoría.",
  manager: "Atiende el kiosco: ventas, inventario, caja, compras y estadísticas (configurable).",
};

export const PERMISSIONS = [
  "dashboard:view",
  "pos:sell",
  "pos:discount",
  "sales:view_all",
  "sales:cancel",
  "products:view",
  "products:manage",
  "products:view_cost",
  "inventory:adjust",
  "cash:operate",
  "cash:history",
  "purchases:manage",
  "suppliers:manage",
  "finance:view",
  "finance:manage",
  "stats:view",
  "ai:use",
  "settings:manage",
  "audit:view",
] as const;

/** Permisos configurables + los exclusivos del Administrador. */
export type Permission = (typeof PERMISSIONS)[number] | "members:manage";

export function isPermission(value: string): value is (typeof PERMISSIONS)[number] {
  return (PERMISSIONS as readonly string[]).includes(value);
}

/** Lo mínimo para decidir permisos: el rol y los permisos efectivos. */
export interface Grant {
  role: Role;
  permissions: ReadonlySet<string>;
}

export function can(grant: Grant | null | undefined, permission: Permission): boolean {
  if (!grant) return false;
  if (grant.role === "admin") return true;
  if (permission === "members:manage") return false;
  return grant.permissions.has(permission);
}
