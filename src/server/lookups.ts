import "server-only";
import { cache } from "react";
import type { OrgContext } from "@/lib/auth/session";
import type { Alert, Establishment, Member, Species } from "@/types/domain";
import type { Role } from "@/lib/auth/permissions";

/** Especies de la organización (incluye inactivas para mostrar históricos). */
export const getSpecies = cache(async (ctx: OrgContext): Promise<Species[]> => {
  const { data, error } = await ctx.supabase.from("species").select("id, code, name, icon, is_system, active").eq("org_id", ctx.org.id).order("is_system", { ascending: false }).order("name");
  if (error) throw error;
  return (data ?? []) as Species[];
});

export const getEstablishments = cache(async (ctx: OrgContext): Promise<Establishment[]> => {
  const { data, error } = await ctx.supabase
    .from("establishments")
    .select("id, name, kind, address, locality, zone, latitude, longitude, responsible_name, phone, registry_number, notes, active, created_at")
    .eq("org_id", ctx.org.id)
    .order("name");
  if (error) throw error;
  return (data ?? []) as Establishment[];
});

export const getMembers = cache(async (ctx: OrgContext): Promise<Member[]> => {
  const { data: rows, error } = await ctx.supabase.from("memberships").select("user_id, role").eq("org_id", ctx.org.id);
  if (error) throw error;
  const ids = (rows ?? []).map((r) => r.user_id);
  const { data: profiles } = ids.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", ids) : { data: [] };
  const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
  return (rows ?? [])
    .map((r) => ({ user_id: r.user_id, role: r.role as Role, full_name: byId.get(r.user_id)?.full_name ?? null, email: byId.get(r.user_id)?.email ?? null }))
    .sort((a, b) => (a.full_name ?? a.email ?? "").localeCompare(b.full_name ?? b.email ?? ""));
});

export function memberName(members: Member[], id: string | null | undefined): string {
  if (!id) return "—";
  const m = members.find((x) => x.user_id === id);
  return m?.full_name ?? m?.email ?? "Usuario";
}

/** Ejecuta el motor de alertas (limitado a una vez por minuto salvo force). */
export async function refreshAlerts(ctx: OrgContext, force = false): Promise<number> {
  const { data, error } = await ctx.supabase.rpc("refresh_alerts", { p_org: ctx.org.id, p_force: force });
  if (error) {
    console.error("[vetguard] refresh_alerts", error.message);
    return 0;
  }
  return (data as number) ?? 0;
}

export const getOpenAlerts = cache(async (ctx: OrgContext, limit = 8): Promise<{ total: number; items: Alert[] }> => {
  const { data, count } = await ctx.supabase
    .from("alerts")
    .select("*", { count: "exact" })
    .eq("org_id", ctx.org.id)
    .in("status", ["open", "acknowledged"])
    .order("severity", { ascending: true })
    .order("last_seen_at", { ascending: false })
    .limit(200);
  const rank: Record<string, number> = { critical: 0, high: 1, moderate: 2, info: 3 };
  const items = ((data ?? []) as Alert[]).sort((a, b) => rank[a.severity] - rank[b.severity] || b.last_seen_at.localeCompare(a.last_seen_at));
  return { total: count ?? items.length, items: items.slice(0, limit) };
});
