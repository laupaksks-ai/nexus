import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, isRole, type Permission, type Role } from "@/lib/auth/permissions";
import { ForbiddenError } from "@/lib/errors";
import type { AccessStatus, MembershipSummary, Profile, Tenant } from "@/types/domain";

export const ACTIVE_TENANT_COOKIE = "bos_tenant";

const TENANT_COLUMNS = "id, name, slug, phone, email, address, city, timezone, currency, is_demo, created_at";

export interface TenantContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  user: { id: string; email: string };
  profile: Profile | null;
  tenant: Tenant;
  role: Role;
  memberships: MembershipSummary[];
  access: AccessStatus | null;
  isPlatformAdmin: boolean;
}

/** Usuario autenticado (getClaims() verifica la firma del JWT). */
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
 * Resuelve la barbería activa del pedido. Las membresías se leen a través de
 * RLS: una cookie manipulada nunca puede seleccionar una barbería ajena.
 */
export const getTenantContext = cache(async (): Promise<TenantContext | null> => {
  const session = await getUser();
  if (!session) return null;
  const { supabase, user } = session;

  const [{ data: rows, error }, { data: profile }, { data: admin }] = await Promise.all([
    supabase.from("memberships").select(`role, created_at, tenants!inner(${TENANT_COLUMNS})`).eq("user_id", user.id).order("created_at", { ascending: true }),
    supabase.from("profiles").select("id, email, full_name, phone").eq("id", user.id).maybeSingle(),
    supabase.from("platform_admins").select("user_id").eq("user_id", user.id).maybeSingle(),
  ]);
  if (error) throw error;

  const memberships: MembershipSummary[] = (rows ?? [])
    .filter((r) => isRole(r.role))
    .map((r) => ({ role: r.role as Role, tenant: r.tenants as unknown as Tenant }));
  if (memberships.length === 0) return null;

  const cookieStore = await cookies();
  const wanted = cookieStore.get(ACTIVE_TENANT_COOKIE)?.value;
  const active = memberships.find((m) => m.tenant.id === wanted) ?? memberships[0]!;

  const { data: access } = await supabase.rpc("tenant_access_status", { p_tenant: active.tenant.id }).maybeSingle();

  return {
    supabase,
    user,
    profile: (profile as Profile | null) ?? null,
    tenant: active.tenant,
    role: active.role,
    memberships,
    access: (access as AccessStatus | null) ?? null,
    isPlatformAdmin: Boolean(admin),
  };
});

/** Para páginas: redirige a login/onboarding si no hay barbería activa. */
export async function requireTenant(permission?: Permission): Promise<TenantContext> {
  const session = await getUser();
  if (!session) redirect("/login");
  const ctx = await getTenantContext();
  if (!ctx) redirect("/onboarding");
  if (permission && !can(ctx.role, permission)) redirect("/dashboard?denied=1");
  return ctx;
}

/** Para server actions y route handlers: lanza en lugar de redirigir. */
export async function authorize(permission?: Permission): Promise<TenantContext> {
  const ctx = await getTenantContext();
  if (!ctx) throw new ForbiddenError("Tu sesión expiró o no pertenecés a ninguna barbería.");
  if (permission && !can(ctx.role, permission)) throw new ForbiddenError();
  return ctx;
}
