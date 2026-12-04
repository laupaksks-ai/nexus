/**
 * Application-level permission matrix. Mirrors the RLS policies in
 * supabase/migrations/20261204000004_rls.sql — the database remains the
 * final authority; this module drives UI affordances and early server checks.
 */
export const ROLES = ["owner", "admin", "employee"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Propietario",
  admin: "Administrador",
  employee: "Empleado",
};

export const PERMISSIONS = {
  "business:read": ["owner", "admin", "employee"],
  "customers:write": ["owner", "admin", "employee"],
  "customers:delete": ["owner", "admin"],
  "transactions:create": ["owner", "admin", "employee"],
  "transactions:manage": ["owner", "admin"],
  "sales:create": ["owner", "admin", "employee"],
  "sales:void": ["owner", "admin"],
  "products:manage": ["owner", "admin"],
  "inventory:move": ["owner", "admin", "employee"],
  "categories:manage": ["owner", "admin"],
  "members:invite": ["owner", "admin"],
  "members:manage": ["owner"],
  "organization:update": ["owner", "admin"],
  "organization:delete": ["owner"],
  "billing:manage": ["owner"],
  "audit:read": ["owner", "admin"],
  "ai:use": ["owner", "admin", "employee"],
  "reports:export": ["owner", "admin", "employee"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}
