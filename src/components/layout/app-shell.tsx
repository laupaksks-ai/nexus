import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MobileNav } from "@/components/layout/mobile-nav";
import { BOTTOM_NAV, NAV_GROUPS } from "@/components/layout/nav-items";
import { TenantSwitcher, type TenantOption } from "@/components/layout/tenant-switcher";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { UserMenu } from "@/components/layout/user-menu";
import { PageTransition } from "@/components/motion/page-transition";
import { ScrollHeader } from "@/components/motion/scroll-header";
import { PullToRefresh } from "@/components/motion/pull-to-refresh";
import { EdgeSwipeBack } from "@/components/motion/edge-swipe-back";
import { canAny } from "@/lib/auth/permissions";
import type { TenantContext } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { NotificationsBell } from "@/modules/notifications/bell";

/** Aviso de prueba por vencer o acceso en solo lectura (datos reales de la suscripción). */
function SubscriptionBanner({ ctx }: { ctx: TenantContext }) {
  const sub = ctx.subscription;
  if (ctx.access !== "full") {
    return (
      <div className="border-b border-destructive/30 bg-destructive/15 px-4 py-2 text-center text-xs sm:text-sm print:hidden">
        Acceso en <strong>solo lectura</strong>: {sub?.status === "trialing" || sub?.status === "expired" ? "la prueba gratuita o la suscripción venció" : "el negocio no tiene una suscripción vigente"}.{" "}
        <Link href="/settings/subscription" className="font-medium text-brand underline-offset-4 hover:underline">
          Ver suscripción
        </Link>
      </div>
    );
  }
  if (sub?.status === "trialing") {
    const days = sub.daysLeft;
    if (days <= 3) {
      return (
        <div className="border-b border-warning/25 bg-warning/10 px-4 py-1.5 text-center text-xs text-warning print:hidden">
          Tu prueba gratuita termina el {formatDate(sub.accessUntil)} ({days <= 1 ? "en menos de un día" : `en ${days} días`}).{" "}
          <Link href="/settings/subscription" className="font-medium underline-offset-4 hover:underline">
            Ver planes
          </Link>
        </div>
      );
    }
  }
  return null;
}

export async function AppShell({ ctx, children }: { ctx: TenantContext; children: ReactNode }) {
  const options: TenantOption[] = ctx.memberships.map((m) => ({ id: m.tenant.id, name: m.tenant.name, role: m.role, isDemo: m.tenant.is_demo }));
  const current = options.find((o) => o.id === ctx.tenant.id)!;
  const switcher = <TenantSwitcher current={current} options={options} />;
  const [{ data: latest }, { count: unread }] = await Promise.all([
    ctx.supabase.from("notifications").select("id, title, body, link, read_at, created_at").eq("tenant_id", ctx.tenant.id).order("created_at", { ascending: false }).limit(8),
    ctx.supabase.from("notifications").select("id", { count: "exact", head: true }).eq("tenant_id", ctx.tenant.id).is("read_at", null),
  ]);
  const allowed = [...NAV_GROUPS.flatMap((g) => g.items), ...BOTTOM_NAV].filter((i) => canAny(ctx.role, i.permission)).map((i) => i.href);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_1fr] print:block">
      <aside className="print:hidden sticky top-0 hidden h-dvh flex-col gap-5 border-r border-border bg-sidebar px-4 py-5 lg:flex">
        <Link href="/dashboard" className="px-1">
          <Logo tagline />
        </Link>
        {switcher}
        <div className="-mx-1 flex-1 overflow-y-auto px-1 scrollbar-thin">
          <SidebarNav allowed={allowed} />
        </div>
        {ctx.subscription ? (
          <Link href="/settings/subscription" className="rounded-lg border border-border/80 px-3 py-2 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground">
            Plan <span className="font-medium text-foreground">{ctx.subscription.planName}</span>
            {ctx.subscription.status === "trialing" ? " · prueba gratuita" : ""}
          </Link>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-col">
        <ScrollHeader
          style={{ viewTransitionName: "app-header" }}
          className="print:hidden sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-2 border-b border-border/70 bg-background/85 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:gap-3 sm:px-6"
        >
          <MobileNav header={switcher} allowed={allowed} />
          <Link href="/dashboard" className="lg:hidden">
            <Logo />
          </Link>
          {ctx.tenant.is_demo ? (
            <Badge variant="warning" className="hidden xl:inline-flex">
              Demostración — datos ficticios
            </Badge>
          ) : null}
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <span className="hidden max-w-48 truncate text-sm text-muted-foreground md:inline lg:hidden">{ctx.tenant.name}</span>
            <NotificationsBell items={latest ?? []} unread={unread ?? 0} timeZone={ctx.tenant.timezone} />
            <UserMenu name={ctx.profile?.full_name ?? null} email={ctx.user.email} />
          </div>
        </ScrollHeader>
        <SubscriptionBanner ctx={ctx} />
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">
          <PullToRefresh />
          <PageTransition>{children}</PageTransition>
        </main>
      </div>
      <BottomNav allowed={allowed} />
      <EdgeSwipeBack />
    </div>
  );
}
