import Link from "next/link";
import type { ReactNode } from "react";
import { Search, ShoppingCart } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Notifications } from "@/components/layout/notifications";
import { OrgSwitcher, type OrgOption } from "@/components/layout/org-switcher";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { UserMenu } from "@/components/layout/user-menu";
import { visibleNav } from "@/components/layout/nav-items";
import { ConnectivityIndicator } from "@/components/pwa/connectivity";
import { PageTransition } from "@/components/motion/page-transition";
import { ScrollHeader } from "@/components/motion/scroll-header";
import { PullToRefresh } from "@/components/motion/pull-to-refresh";
import { EdgeSwipeBack } from "@/components/motion/edge-swipe-back";
import { can } from "@/lib/auth/permissions";
import type { OrgContext } from "@/lib/auth/session";
import { cn } from "@/lib/utils";
import { getOpenNotifications, notificationHref } from "@/server/notifications";

export async function AppShell({ ctx, children }: { ctx: OrgContext; children: ReactNode }) {
  const [notifications, { data: openSessions }] = await Promise.all([
    getOpenNotifications(ctx, 20),
    ctx.supabase.from("cash_sessions").select("id, number").eq("org_id", ctx.org.id).eq("status", "open").limit(3),
  ]);
  const critical = notifications.items.filter((n) => n.severity === "critical").length;
  const allowed = visibleNav(ctx).flatMap((g) => g.items.map((i) => i.href));
  const options: OrgOption[] = ctx.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: m.role }));
  const current = options.find((o) => o.id === ctx.org.id)!;
  const switcher = <OrgSwitcher current={current} options={options} />;
  const cashOpen = (openSessions ?? []).length > 0;
  const canCash = can(ctx, "cash:operate") || can(ctx, "cash:history");

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr] print:block">
      <a
        href="#contenido"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Saltar al contenido
      </a>
      <aside className="print:hidden sticky top-0 hidden h-dvh flex-col gap-5 border-r border-border bg-sidebar px-4 py-5 lg:flex">
        <Link href="/dashboard" className="px-1">
          <Logo tagline />
        </Link>
        {switcher}
        <div className="-mx-1 flex-1 overflow-y-auto px-1 scrollbar-thin">
          <SidebarNav allowed={allowed} notificationCount={notifications.total} />
        </div>
        {canCash ? (
          <Link
            href="/cash"
            className={cn(
              "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors",
              cashOpen ? "border-primary/30 bg-primary/10 text-primary hover:bg-primary/15" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            <span className={cn("size-2 rounded-full", cashOpen ? "vg-live bg-primary" : "bg-muted-foreground/60")} />
            {cashOpen ? `Caja abierta · #${openSessions![0].number}` : "Caja cerrada"}
          </Link>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-col">
        <ScrollHeader
          style={{ viewTransitionName: "app-header" }}
          className="print:hidden sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-2 border-b border-border/70 bg-background/85 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:gap-3 sm:px-6"
        >
          <MobileNav header={switcher} allowed={allowed} notificationCount={notifications.total} />
          <Link href="/dashboard" className="lg:hidden">
            <Logo />
          </Link>
          {allowed.includes("/products") ? (
            <form action="/products" className="relative ml-2 hidden max-w-sm flex-1 md:block" role="search">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                name="q"
                placeholder="Buscar producto, código o código de barras…"
                aria-label="Buscar productos"
                className="h-9 w-full rounded-lg border border-input bg-card/60 pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-[3px] focus:ring-ring/20"
              />
            </form>
          ) : null}
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <ConnectivityIndicator />
            {can(ctx, "pos:sell") ? (
              <Button asChild size="sm" className="hidden sm:inline-flex">
                <Link href="/pos">
                  <ShoppingCart />
                  Vender
                </Link>
              </Button>
            ) : null}
            <ThemeToggle />
            <Notifications
              total={notifications.total}
              critical={critical}
              items={notifications.items.map((n) => ({ id: n.id, title: n.title, detail: n.body, severity: n.severity, href: notificationHref(n) }))}
            />
            <UserMenu name={ctx.profile?.full_name ?? null} email={ctx.user.email} />
          </div>
        </ScrollHeader>
        <main id="contenido" tabIndex={-1} className="mx-auto outline-none w-full max-w-[1400px] flex-1 px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">
          <PullToRefresh />
          <PageTransition>{children}</PageTransition>
        </main>
      </div>
      <BottomNav allowed={allowed} />
      <EdgeSwipeBack />
    </div>
  );
}
