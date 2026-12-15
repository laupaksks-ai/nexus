/**
 * Matriz de permisos de BARBER OS.
 *
 * La autoridad final es la base de datos (tabla `role_permissions` + RLS,
 * supabase/migrations/20261215000001_core.sql). Esta copia se usa para decidir
 * qué muestra la interfaz y para un primer control en el servidor. Un test de
 * base de datos verifica que ambas matrices sean idénticas.
 */
export const ROLES = ["owner", "manager", "receptionist", "barber"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Dueño",
  manager: "Encargado",
  receptionist: "Recepción",
  barber: "Barbero",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  owner: "Control total de la barbería, incluida la suscripción.",
  manager: "Opera la barbería completa: agenda, equipo, finanzas y configuración.",
  receptionist: "Agenda de todo el equipo, clientes y cobros en mostrador.",
  barber: "Su agenda, sus clientes y sus métricas.",
};

/** Jerarquía: solo se asignan roles por debajo del propio (el dueño puede todo). */
export const ROLE_RANK: Record<Role, number> = { owner: 40, manager: 30, receptionist: 20, barber: 10 };

const ALL: readonly Role[] = ROLES;
const MANAGEMENT: readonly Role[] = ["owner", "manager"];
const FRONT_DESK: readonly Role[] = ["owner", "manager", "receptionist"];

export const PERMISSIONS = {
  "tenant:update": MANAGEMENT,
  "members:manage": MANAGEMENT,
  "billing:view": MANAGEMENT,
  "billing:manage": ["owner"],
  "audit:view": MANAGEMENT,
  "dashboard:view": ALL,
  "finance:view": MANAGEMENT,
  "payments:create": ALL,
  "services:manage": MANAGEMENT,
  "employees:manage": MANAGEMENT,
  "schedule:manage": MANAGEMENT,
  "appointments:view_all": FRONT_DESK,
  "appointments:view_own": ["owner", "manager", "barber"],
  "appointments:manage_all": FRONT_DESK,
  "appointments:manage_own": ["owner", "manager", "barber"],
  "customers:view": FRONT_DESK,
  "customers:view_own": ["owner", "manager", "barber"],
  "customers:manage": ALL, // el barbero da de alta walk-ins; RLS limita su edición a sus clientes
  "customers:export": MANAGEMENT,
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

/** Roles que `actor` puede asignar o modificar. */
export function assignableRoles(actor: Role | null | undefined): Role[] {
  if (!actor || !can(actor, "members:manage")) return [];
  if (actor === "owner") return [...ROLES];
  return ROLES.filter((r) => ROLE_RANK[r] < ROLE_RANK[actor]);
}

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}
