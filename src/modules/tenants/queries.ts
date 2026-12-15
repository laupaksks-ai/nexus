import "server-only";
import type { TenantContext } from "@/lib/auth/session";

export interface TeamMember {
  id: string;
  name: string;
  role: string;
}

/** Empleados activos del negocio (para asignar técnico y mostrar nombres). */
export async function getTeam(ctx: TenantContext): Promise<TeamMember[]> {
  const { data: members, error } = await ctx.supabase
    .from("tenant_members")
    .select("user_id, status, roles!inner(key)")
    .eq("tenant_id", ctx.tenant.id)
    .eq("status", "active");
  if (error) throw error;
  const ids = (members ?? []).map((m) => m.user_id);
  const { data: profiles } = ids.length ? await ctx.supabase.from("profiles").select("id, email, full_name").in("id", ids) : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return (members ?? [])
    .map((m) => {
      const p = byId.get(m.user_id);
      return { id: m.user_id, name: p?.full_name || p?.email || "Usuario", role: (m.roles as unknown as { key: string }).key };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}
