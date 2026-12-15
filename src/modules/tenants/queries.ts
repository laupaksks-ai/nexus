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

/** Nombres de usuarios (p. ej. quién abrió una caja). Quien ya no es visible aparece como "Ex integrante". */
export async function getPeopleNames(ctx: TenantContext, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (unique.length === 0) return new Map();
  const { data } = await ctx.supabase.from("profiles").select("id, email, full_name").in("id", unique);
  const map = new Map((data ?? []).map((p) => [p.id, p.full_name || p.email || "Usuario"]));
  for (const id of unique) if (!map.has(id)) map.set(id, "Ex integrante");
  return map;
}
