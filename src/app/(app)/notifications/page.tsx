import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, BellOff, CalendarClock, Info, PackageX, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { MarkAllReadButton } from "@/modules/notifications/mark-read";
import { getOpenNotifications, notificationHref } from "@/server/notifications";
import type { NotificationRow } from "@/types/domain";

export const metadata: Metadata = { title: "Notificaciones" };

const KIND_ICON: Record<NotificationRow["kind"], typeof Info> = {
  low_stock: PackageX,
  out_of_stock: PackageX,
  expiring: CalendarClock,
  expired: CalendarClock,
  cash_difference: Wallet,
  overdue_credit: AlertTriangle,
  high_expense: AlertTriangle,
  no_movement: Info,
};
const SEVERITY: Record<NotificationRow["severity"], { label: string; variant: "destructive" | "warning" | "secondary" }> = {
  critical: { label: "Urgente", variant: "destructive" },
  warning: { label: "Atención", variant: "warning" },
  info: { label: "Info", variant: "secondary" },
};

export default async function NotificationsPage() {
  const ctx = await requireOrg();
  const { items, unread } = await getOpenNotifications(ctx, 200);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <PageHeader
        title="Notificaciones"
        description="Alertas calculadas con los datos reales del comercio. Se resuelven solas cuando corregís la situación (reponés stock, das de baja un lote, cobrás un fiado…)."
        actions={unread ? <MarkAllReadButton /> : null}
      />
      {items.length === 0 ? (
        <EmptyState icon={BellOff} title="No hay alertas" description="Cuando haya stock bajo, vencimientos, diferencias de caja o fiados vencidos, te avisamos acá." />
      ) : (
        <Card className="py-0">
          <CardContent className="px-0">
            <ul className="divide-y divide-border">
              {items.map((n) => {
                const Icon = KIND_ICON[n.kind] ?? Info;
                const sev = SEVERITY[n.severity];
                return (
                  <li key={n.id}>
                    <Link href={notificationHref(n)} className={cn("flex gap-3 px-5 py-3 hover:bg-muted/40", !n.read_at && "bg-primary/5")}>
                      <Icon className={cn("mt-0.5 size-4 shrink-0", n.severity === "critical" ? "text-destructive" : n.severity === "warning" ? "text-warning" : "text-muted-foreground")} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{n.title}</span>
                          <Badge variant={sev.variant}>{sev.label}</Badge>
                          {!n.read_at ? <span className="size-2 rounded-full bg-primary" aria-label="No leída" /> : null}
                        </span>
                        {n.body ? <span className="block text-sm text-muted-foreground">{n.body}</span> : null}
                        <span className="block text-xs text-muted-foreground">{formatDateTime(n.created_at)}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
