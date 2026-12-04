import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, type Permission, type Role } from "@/lib/auth/permissions";
import { ForbiddenError } from "@/lib/errors";
import type { Organization, PlanTier, Profile } from "@/types/domain";

export const ACTIVE_ORG_COOKIE = "nexus_org";

export interface OrgContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  user: { id: string; email: string };
  profile: Profile | null;
  org: Organization;
  role: Role;
  plan: PlanTier;
  memberships: { org: Organization; role: Role }[];
}

/** Current authenticated user (validated against Supabase Auth). */
export const getUser = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return { supabase, user: { id: data.user.id, email: data.user.email ?? "" } };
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
      .select("role, organizations!inner(id, name, slug, currency, industry, timezone, is_demo, created_at)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    supabase.from("profiles").select("id, email, full_name, avatar_url").eq("id", user.id).maybeSingle(),
  ]);

  const memberships = (rows ?? []).map((r) => ({
    role: r.role as Role,
    org: r.organizations as unknown as Organization,
  }));
  if (memberships.length === 0) return null;

  const cookieStore = await cookies();
  const wanted = cookieStore.get(ACTIVE_ORG_COOKIE)?.value;
  const active = memberships.find((m) => m.org.id === wanted) ?? memberships[0];

  const { data: plan } = await supabase.rpc("org_plan", { p_org: active.org.id });

  return {
    supabase,
    user,
    profile: (profile as Profile | null) ?? null,
    org: active.org,
    role: active.role,
    plan: (plan as PlanTier) ?? "free",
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
  if (!ctx) throw new ForbiddenError("Tu sesión expiró o no pertenecés a ninguna empresa.");
  if (!can(ctx.role, permission)) throw new ForbiddenError();
  return ctx;
}
