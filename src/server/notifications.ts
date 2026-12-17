import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { READY_SECTIONS } from "@/components/layout/nav-items";
import type { NotificationRow } from "@/types/domain";

const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 } as const;

/** Recalcula las alertas (la base lo limita a una vez por minuto) y devuelve las abiertas. */
export async function getOpenNotifications(ctx: OrgContext, limit = 50): Promise<{ items: NotificationRow[]; total: number; unread: number }> {
  await ctx.supabase.rpc("refresh_notifications", { p_org: ctx.org.id, p_force: false });
  const { data, count } = await ctx.supabase
    .from("notifications")
    .select("id, kind, severity, title, body, entity_type, entity_id, created_at, read_at", { count: "exact" })
    .eq("org_id", ctx.org.id)
    .is("resolved_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);
  const items = ((data ?? []) as NotificationRow[]).sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return { items, total: count ?? items.length, unread: items.filter((i) => !i.read_at).length };
}

export function notificationHref(n: Pick<NotificationRow, "entity_type" | "entity_id" | "kind">): string {
  switch (n.entity_type) {
    case "product":
      return `/products/${n.entity_id}`;
    case "cash_session":
      return `/cash/${n.entity_id}`;
    case "customer":
      // La ficha de clientes y fiados llega en la etapa 3.
      return READY_SECTIONS.has("/customers") ? `/customers/${n.entity_id}` : "/notifications";
    default:
      return "/notifications";
  }
}
