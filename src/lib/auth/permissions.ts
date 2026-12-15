/**
 * Matriz de permisos de NEXUS REPAIR. Es idéntica a la sembrada en
 * supabase/migrations/20261215000001_foundation.sql (tests/db/nexus.test.ts
 * verifica que no diverjan). La base de datos es la autoridad final (RLS);
 * este módulo decide qué muestra la interfaz y hace un primer control en el
 * servidor para dar mensajes claros.
 */
export const ROLES = ["owner", "admin", "technician", "receptionist", "accountant"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Propietario",
  admin: "Administrador",
  technician: "Técnico",
  receptionist: "Recepcionista",
  accountant: "Contador",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Control total del negocio, incluida la suscripción.",
  admin: "Gestiona todo el negocio salvo la suscripción.",
  technician: "Gestiona reparaciones, diagnósticos y repuestos utilizados. No ve finanzas.",
  receptionist: "Registra clientes, órdenes y pagos, y opera la caja.",
  accountant: "Consulta finanzas, reportes y auditoría; registra egresos.",
};

/** Rango del rol: nadie puede asignar ni modificar a alguien de rango mayor. */
export const ROLE_RANK: Record<Role, number> = { owner: 100, admin: 80, accountant: 40, receptionist: 30, technician: 30 };

const ALL: readonly Role[] = ROLES;
const MANAGERS: readonly Role[] = ["owner", "admin"];

export const PERMISSIONS = {
  "dashboard:read": ALL,
  "customers:read": ALL,
  "customers:write": ["owner", "admin", "receptionist"],
  "customers:delete": MANAGERS,
  "repairs:read": ALL,
  "repairs:write": ["owner", "admin", "technician", "receptionist"],
  "repairs:delete": MANAGERS,
  "repairs:deliver_with_debt": MANAGERS,
  "inventory:read": ALL,
  "inventory:write": MANAGERS,
  "inventory:adjust": MANAGERS,
  "warranties:read": ALL,
  "warranties:write": ["owner", "admin", "technician", "receptionist"],
  "finance:read": ["owner", "admin", "accountant"],
  "payments:register": ["owner", "admin", "receptionist"],
  "payments:void": MANAGERS,
  "expenses:write": ["owner", "admin", "accountant"],
  "cash:operate": ["owner", "admin", "receptionist"],
  "automations:manage": MANAGERS,
  "messages:send": ["owner", "admin", "technician", "receptionist"],
  "marketing:manage": MANAGERS,
  "ai:use": ["owner", "admin", "technician", "accountant"],
  "reports:read": ["owner", "admin", "accountant"],
  "audit:read": ["owner", "admin", "accountant"],
  "members:manage": MANAGERS,
  "settings:manage": MANAGERS,
  "billing:manage": ["owner"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

/** Uno o varios permisos: alcanza con tener cualquiera de ellos. */
export type PermissionSet = Permission | readonly Permission[];

export function canAny(role: Role | null | undefined, permissions: PermissionSet): boolean {
  return (typeof permissions === "string" ? [permissions] : permissions).some((p) => can(role, p));
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
