import Link from "next/link";
import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MarkAllReadButton } from "@/modules/notifications/mark-all-read";

export const metadata: Metadata = { title: "Notificaciones" };
const PAGE_SIZE = 30;

export default async function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  const ctx = await requireTenant();
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const { data, count, error } = await ctx.supabase
    .from("notifications")
    .select("id, title, body, link, read_at, created_at", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw error;
  const rows = data ?? [];

  return (
    <>
      <PageHeader
        title="Notificaciones"
        description="Avisos para vos: órdenes asignadas, stock bajo y mensajes que no se pudieron enviar."
        actions={rows.some((n) => !n.read_at) ? <MarkAllReadButton /> : null}
      />
      {rows.length === 0 ? (
        <EmptyState icon={Bell} title="No tenés notificaciones" description="Cuando te asignen una orden o haya algo para revisar, va a aparecer acá." />
      ) : (
        <Card className="gap-0 py-0">
          <ul className="divide-y divide-border">
            {rows.map((n) => (
              <li key={n.id}>
                <Link href={n.link ?? "/notifications"} className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-accent/40">
                  <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-primary")} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-sm", n.read_at ? "text-muted-foreground" : "font-medium")}>{n.title}</span>
                    {n.body ? <span className="block text-sm text-muted-foreground">{n.body}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular">{formatDateTime(n.created_at, ctx.tenant.timezone)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/notifications" params={{}} />
          </div>
        </Card>
      )}
    </>
  );
}
