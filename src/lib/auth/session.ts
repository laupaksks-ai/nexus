import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, type Grant, type Permission, type Role } from "@/lib/auth/permissions";
import { ForbiddenError } from "@/lib/errors";
import type { Organization, Profile } from "@/types/domain";

export const ACTIVE_ORG_COOKIE = "kn_org";

export const ORG_COLUMNS =
  "id, name, slug, legal_name, tax_id, address, phone, timezone, currency, receipt_footer, allow_negative_stock, expiry_warning_days, no_movement_days, credit_due_days, expense_alert_amount, cash_diff_tolerance, notify_kinds, created_at";

export interface OrgContext extends Grant {
  supabase: Awaited<ReturnType<typeof createClient>>;
  user: { id: string; email: string };
  profile: Profile | null;
  org: Organization;
  memberships: { org: Pick<Organization, "id" | "name">; role: Role }[];
}

/**
 * Usuario autenticado. getClaims() verifica la firma del JWT (con claves
 * asimétricas, localmente y sin un viaje extra al servidor de Auth).
 */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return { supabase, user: { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" } };
});

export async function requireUser() {
  const session = await getUser();
  if (!session) redirect("/login");
  return session;
}

/**
 * Comercio activo de la solicitud y permisos efectivos del usuario en él.
 * Las membresías se leen con RLS: una cookie falsificada nunca selecciona un
 * comercio ajeno.
 */
export const getOrgContext = cache(async (): Promise<OrgContext | null> => {
  const session = await getUser();
  if (!session) return null;
  const { supabase, user } = session;

  const [{ data: rows }, { data: profile }] = await Promise.all([
    supabase
      .from("memberships")
      .select("role, organizations!inner(id, name)")
      .eq("user_id", user.id)
      .eq("active", true)
      .order("created_at", { ascending: true }),
    supabase.from("profiles").select("id, email, full_name").eq("id", user.id).maybeSingle(),
  ]);

  const memberships = (rows ?? []).map((r) => ({
    role: r.role as Role,
    org: r.organizations as unknown as Pick<Organization, "id" | "name">,
  }));
  if (memberships.length === 0) return null;

  const cookieStore = await cookies();
  const wanted = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;
  const active = memberships.find((m) => m.org.id === wanted) ?? memberships[0];

  const [{ data: org }, { data: perms }] = await Promise.all([
    supabase.from("organizations").select(ORG_COLUMNS).eq("id", active.org.id).single(),
    active.role === "admin"
      ? Promise.resolve({ data: [] as { permission: string }[] })
      : supabase.from("role_permissions").select("permission").eq("org_id", active.org.id).eq("role", active.role),
  ]);
  if (!org) return null;

  return {
    supabase,
    user,
    profile: (profile as Profile | null) ?? null,
    org: org as unknown as Organization,
    role: active.role,
    permissions: new Set((perms ?? []).map((p) => p.permission)),
    memberships,
  };
});

/** Para páginas: redirige a login/onboarding si no hay comercio, o al inicio si falta el permiso. */
export async function requireOrg(permission?: Permission): Promise<OrgContext> {
  const session = await getUser();
  if (!session) redirect("/login");
  const ctx = await getOrgContext();
  if (!ctx) redirect("/onboarding");
  if (permission && !can(ctx, permission)) redirect(`${homePath(ctx)}?denied=1`);
  return ctx;
}

/** Para server actions y route handlers: lanza en lugar de redirigir. */
export async function authorize(permission: Permission): Promise<OrgContext> {
  const ctx = await getOrgContext();
  if (!ctx) throw new ForbiddenError("Tu sesión expiró o no pertenecés a ningún comercio.");
  if (!can(ctx, permission)) throw new ForbiddenError();
  return ctx;
}

/** Pantalla de inicio según los permisos: el dashboard o, si no lo ve, la caja rápida. */
export function homePath(grant: Grant): string {
  if (can(grant, "dashboard:view")) return "/dashboard";
  if (can(grant, "pos:sell")) return "/pos";
  return "/products";
}
