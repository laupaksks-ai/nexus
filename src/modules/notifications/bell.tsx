"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { markNotificationsReadAction } from "./actions";

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export function NotificationsBell({ items, unread, timeZone }: { items: NotificationItem[]; unread: number; timeZone: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const markAll = () =>
    start(async () => {
      if ((await markNotificationsReadAction()).ok) router.refresh();
    });
  const open = (n: NotificationItem) => {
    if (!n.read_at) void markNotificationsReadAction([n.id]).then(() => router.refresh());
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="relative flex size-9 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={unread ? `Notificaciones: ${unread} sin leer` : "Notificaciones"}
      >
        <Bell className="size-[18px]" />
        {unread ? (
          <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-4 text-primary-foreground tabular-nums">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between font-normal">
          <span className="text-sm font-medium text-foreground">Notificaciones</span>
          {unread ? (
            <button type="button" onClick={markAll} disabled={pending} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50">
              <CheckCheck className="size-3.5" /> Marcar todo leído
            </button>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">No tenés notificaciones.</p>
        ) : (
          items.map((n) => (
            <DropdownMenuItem key={n.id} asChild className="items-start">
              <Link href={n.link ?? "/notifications"} onClick={() => open(n)} className="flex flex-col items-start gap-0.5">
                <span className={cn("flex w-full items-start gap-2 text-sm", n.read_at ? "text-muted-foreground" : "font-medium text-foreground")}>
                  {n.read_at ? null : <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />}
                  <span className="line-clamp-2">{n.title}</span>
                </span>
                {n.body ? <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span> : null}
                <span className="text-[11px] text-muted-foreground">{formatDateTime(n.created_at, timeZone)}</span>
              </Link>
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/notifications" className="justify-center text-sm">
            Ver todas
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
