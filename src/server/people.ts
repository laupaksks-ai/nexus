import "server-only";
import type { OrgContext } from "@/lib/auth/session";

/** Nombres de los usuarios que registraron operaciones (para "quién y cuándo"). */
export async function getPeopleNames(ctx: OrgContext, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((v): v is string => Boolean(v)))];
  if (!unique.length) return new Map();
  const { data } = await ctx.supabase.from("profiles").select("id, full_name, email").in("id", unique);
  return new Map(
    ((data ?? []) as { id: string; full_name: string | null; email: string | null }[]).map((p) => [p.id, p.full_name?.trim() || p.email?.split("@")[0] || "Usuario"]),
  );
}
