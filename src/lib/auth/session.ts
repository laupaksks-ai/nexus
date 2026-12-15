import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can, canAny, isRole, type Permission, type PermissionSet, type Role } from "@/lib/auth/permissions";
import { ForbiddenError, SubscriptionInactiveError } from "@/lib/errors";
import type { Profile, SubscriptionInfo, TenantAccess, TenantSummary } from "@/types/domain";

export const ACTIVE_TENANT_COOKIE = "nexus_tenant";

export interface TenantContext {
  supabase: Awaited<ReturnType<typeof createClient>>;
  user: { id: string; email: string };
  profile: Profile | null;
  tenant: TenantSummary;
  role: Role;
  /** 'full' = puede operar; 'read_only' = prueba/suscripción vencida o negocio suspendido. */
  access: TenantAccess;
  subscription: SubscriptionInfo | null;
  memberships: { tenant: TenantSummary; role: Role }[];
}

const TENANT_COLUMNS = "id, name, slug, timezone, currency, order_prefix, is_demo, status";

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
 * Resuelve el negocio activo del pedido. Las membresías se leen con el JWT del
 * usuario (RLS), así que una cookie falsificada nunca selecciona un negocio
 * ajeno: la cookie solo elige entre los negocios a los que ya pertenece.
 */
export const getTenantContext = cache(async (): Promise<TenantContext | null> => {
  const session = await getUser();
  if (!session) return null;
  const { supabase, user } = session;

  const [{ data: rows, error }, { data: profile }] = await Promise.all([
    supabase
      .from("tenant_members")
      .select(`created_at, roles!inner(key), tenants!inner(${TENANT_COLUMNS})`)
      .eq("user_id", user.id)
      .eq("status", "active")
      .order("created_at", { ascending: true }),
    supabase.from("profiles").select("id, email, full_name, phone").eq("id", user.id).maybeSingle(),
  ]);
  if (error) throw error;

  const memberships = (rows ?? []).flatMap((r) => {
    const role = (r.roles as unknown as { key: string }).key;
    return isRole(role) ? [{ role, tenant: r.tenants as unknown as TenantSummary }] : [];
  });
  if (memberships.length === 0) return null;

  const wanted = (await cookies()).get(ACTIVE_TENANT_COOKIE)?.value;
  const active = memberships.find((m) => m.tenant.id === wanted) ?? memberships[0];

  const [{ data: sub }, { data: access }] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("status, trial_ends_at, current_period_end, access_until, cancel_at_period_end, subscription_plans!inner(code, name, limits, features)")
      .eq("tenant_id", active.tenant.id)
      .maybeSingle(),
    supabase.rpc("tenant_access", { p_tenant: active.tenant.id }),
  ]);

  const plan = sub?.subscription_plans as unknown as { code: string; name: string; limits: Record<string, number | null>; features: string[] } | undefined;
  return {
    supabase,
    user,
    profile: (profile as Profile | null) ?? null,
    tenant: active.tenant,
    role: active.role,
    access: access === "full" ? "full" : "read_only",
    subscription: sub && plan
      ? {
          status: sub.status as SubscriptionInfo["status"],
          trialEndsAt: sub.trial_ends_at,
          currentPeriodEnd: sub.current_period_end,
          accessUntil: sub.access_until,
          daysLeft: Math.max(0, Math.ceil((new Date(sub.access_until).getTime() - Date.now()) / 86_400_000)),
          cancelAtPeriodEnd: sub.cancel_at_period_end,
          planCode: plan.code,
          planName: plan.name,
          limits: plan.limits,
          features: plan.features,
        }
      : null,
    memberships,
  };
});

/** Para páginas: redirige a login / onboarding cuando no hay negocio activo. */
export async function requireTenant(permission?: PermissionSet): Promise<TenantContext> {
  const session = await getUser();
  if (!session) redirect("/login");
  const ctx = await getTenantContext();
  if (!ctx) redirect("/onboarding");
  if (permission && !canAny(ctx.role, permission)) redirect("/dashboard?denied=1");
  return ctx;
}

/**
 * Para server actions que MODIFICAN datos: exige el permiso y una suscripción
 * vigente. Lanza en lugar de redirigir. La base de datos vuelve a verificar
 * ambas cosas (RLS y assert_can).
 */
export async function authorize(permission: Permission): Promise<TenantContext> {
  const ctx = await authorizeRead(permission);
  if (ctx.access !== "full") throw new SubscriptionInactiveError();
  return ctx;
}

/** Para lecturas (exportaciones, PDF, consultas): solo exige el permiso. */
export async function authorizeRead(permission: Permission): Promise<TenantContext> {
  const ctx = await getTenantContext();
  if (!ctx) throw new ForbiddenError("Tu sesión expiró o no pertenecés a ningún negocio.");
  if (!can(ctx.role, permission)) throw new ForbiddenError();
  return ctx;
}
