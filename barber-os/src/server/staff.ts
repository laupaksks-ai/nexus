import "server-only";
import type { TenantContext } from "@/lib/auth/session";
import type { MemberOption } from "@/modules/staff/employee-forms";

/** Miembros que todavía no están vinculados a un barbero (más el actual, si lo hay). */
export async function getMemberOptions(ctx: TenantContext, keepUserId?: string | null): Promise<MemberOption[]> {
  const [{ data: members, error }, { data: linked }] = await Promise.all([
    ctx.supabase.from("memberships").select("user_id, role").eq("tenant_id", ctx.tenant.id),
    ctx.supabase.from("employees").select("user_id").eq("tenant_id", ctx.tenant.id).not("user_id", "is", null),
  ]);
  if (error) throw error;
  const taken = new Set((linked ?? []).map((l) => l.user_id as string));
  const free = (members ?? []).filter((m) => !taken.has(m.user_id) || m.user_id === keepUserId);
  if (free.length === 0) return [];
  const { data: profiles } = await ctx.supabase.from("profiles").select("id, full_name, email").in("id", free.map((m) => m.user_id));
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return free.map((m) => {
    const p = byId.get(m.user_id);
    return { user_id: m.user_id, label: p?.full_name ? `${p.full_name} (${p.email})` : (p?.email ?? "Miembro") };
  });
}

export async function getEmployees(ctx: TenantContext, { activeOnly = false } = {}) {
  let q = ctx.supabase.from("employees").select("id, display_name, color, active, user_id").eq("tenant_id", ctx.tenant.id).order("display_name");
  if (activeOnly) q = q.eq("active", true);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}
