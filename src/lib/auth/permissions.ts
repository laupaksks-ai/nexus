/**
 * Matriz de permisos de la aplicación. Refleja las políticas RLS de
 * supabase/migrations/20261211000005_rls.sql — la base de datos es la
 * autoridad final; este módulo define qué muestra la interfaz y hace un
 * primer control en el servidor.
 */
export const ROLES = ["admin", "supervisor", "inspector", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrador",
  supervisor: "Supervisor",
  inspector: "Inspector",
  viewer: "Consulta",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: "Control total: equipo, organización, validación veterinaria de protocolos y criterios clínicos.",
  supervisor: "Gestiona establecimientos, especies y protocolos; corrige y anula registros; ve la auditoría.",
  inspector: "Registra animales, inspecciones, actuaciones, observaciones, incidentes y fotos. Usa la IA.",
  viewer: "Solo consulta fichas, informes y estadísticas. Ve ubicaciones aproximadas.",
};

const ALL: readonly Role[] = ROLES;
const WRITERS: readonly Role[] = ["admin", "supervisor", "inspector"];
const MANAGERS: readonly Role[] = ["admin", "supervisor"];
const ADMIN: readonly Role[] = ["admin"];

export const PERMISSIONS = {
  "data:read": ALL,
  "animals:write": WRITERS,
  "animals:archive": MANAGERS,
  "animals:delete": ADMIN,
  "records:create": WRITERS, // actuaciones, inspecciones, observaciones, incidentes, fotos, tareas
  "records:void": MANAGERS,
  "records:correct": MANAGERS,
  "establishments:manage": MANAGERS,
  "species:manage": MANAGERS,
  "protocols:manage": MANAGERS,
  "protocols:validate": ADMIN,
  "alerts:handle": WRITERS,
  "alert_rules:manage": ADMIN,
  "qr:rotate": MANAGERS,
  "ai:use": WRITERS,
  "reports:generate": ALL,
  "data:export": MANAGERS,
  "map:precise": WRITERS,
  "audit:read": MANAGERS,
  "members:manage": ADMIN,
  "organization:update": ADMIN,
  "organization:delete": ADMIN,
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}
