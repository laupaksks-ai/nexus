import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, type Permission, type Role } from "@/lib/auth/permissions";
import { ForbiddenError } from "@/lib/errors";
import type { Organization, Profile } from "@/types/domain";

export const ACTIVE_ORG_COOKIE = "vetguard_org";

export interface OrgContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  user: { id: string; email: string };
  profile: Profile | null;
  org: Organization;
  role: Role;
  memberships: { org: Organization; role: Role }[];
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
 * Resolves the active organization for the current request. Membership is
 * read through RLS, so a forged cookie can never select a foreign org.
 */
export const getOrgContext = cache(async (): Promise<OrgContext | null> => {
  const session = await getUser();
  if (!session) return null;
  const { supabase, user } = session;

  const [{ data: rows }, { data: profile }] = await Promise.all([
    supabase
      .from("memberships")
      .select("role, organizations!inner(id, name, slug, kind, region, timezone, is_demo, created_at)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    supabase.from("profiles").select("id, email, full_name, professional_id").eq("id", user.id).maybeSingle(),
  ]);

  const memberships = (rows ?? []).map((r) => ({
    role: r.role as Role,
    org: r.organizations as unknown as Organization,
  }));
  if (memberships.length === 0) return null;

  const cookieStore = await cookies();
  const wanted = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;
  const active = memberships.find((m) => m.org.id === wanted) ?? memberships[0];

  return {
    supabase,
    user,
    profile: (profile as Profile | null) ?? null,
    org: active.org,
    role: active.role,
    memberships,
  };
});

/** For pages: redirects to login/onboarding when there is no active org. */
export async function requireOrg(permission?: Permission): Promise<OrgContext> {
  const session = await getUser();
  if (!session) redirect("/login");
  const ctx = await getOrgContext();
  if (!ctx) redirect("/onboarding");
  if (permission && !can(ctx.role, permission)) redirect("/dashboard?denied=1");
  return ctx;
}

/** For server actions & route handlers: throws instead of redirecting. */
export async function authorize(permission: Permission): Promise<OrgContext> {
  const ctx = await getOrgContext();
  if (!ctx) throw new ForbiddenError("Tu sesión expiró o no pertenecés a ninguna organización.");
  if (!can(ctx.role, permission)) throw new ForbiddenError();
  return ctx;
}

/**
 * Like authorize(), but for an explicit organization (offline sync sends the
 * org each record was created in, which may differ from the active one).
 */
export async function authorizeFor(orgId: string, permission: Permission): Promise<OrgContext> {
  const ctx = await getOrgContext();
  if (!ctx) throw new ForbiddenError("Tu sesión expiró o no pertenecés a ninguna organización.");
  const m = ctx.memberships.find((x) => x.org.id === orgId);
  if (!m) throw new ForbiddenError("No pertenecés a la organización de estos registros.");
  if (!can(m.role, permission)) throw new ForbiddenError();
  return { ...ctx, org: m.org, role: m.role };
}
