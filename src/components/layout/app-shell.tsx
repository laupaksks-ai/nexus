import Link from "next/link";
import type { ReactNode } from "react";
import { BrainCircuit, Search } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BottomNav } from "@/components/layout/bottom-nav";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Notifications } from "@/components/layout/notifications";
import { OrgSwitcher, type OrgOption } from "@/components/layout/org-switcher";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { UserMenu } from "@/components/layout/user-menu";
import { ConnectivityIndicator } from "@/components/pwa/connectivity";
import { PageTransition } from "@/components/motion/page-transition";
import { ScrollHeader } from "@/components/motion/scroll-header";
import { PullToRefresh } from "@/components/motion/pull-to-refresh";
import { EdgeSwipeBack } from "@/components/motion/edge-swipe-back";
import { can } from "@/lib/auth/permissions";
import type { OrgContext } from "@/lib/auth/session";
import { alertHref } from "@/lib/links";
import { getOpenAlerts, refreshAlerts } from "@/server/lookups";

export async function AppShell({ ctx, children }: { ctx: OrgContext; children: ReactNode }) {
  // En paralelo: el recálculo de alertas está limitado a una vez por minuto,
  // así que leerlas sin esperarlo muestra, como mucho, un minuto de atraso.
  const [, alerts] = await Promise.all([refreshAlerts(ctx), getOpenAlerts(ctx)]);
  const critical = alerts.items.filter((a) => a.severity === "critical").length;
  const options: OrgOption[] = ctx.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: m.role, isDemo: m.org.is_demo }));
  const current = options.find((o) => o.id === ctx.org.id)!;
  const switcher = <OrgSwitcher current={current} options={options} />;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[264px_1fr] print:block">
      <aside className="print:hidden sticky top-0 hidden h-dvh flex-col gap-5 border-r border-border bg-sidebar px-4 py-5 lg:flex">
        <Link href="/dashboard" className="px-1">
          <Logo tagline />
        </Link>
        {switcher}
        <div className="-mx-1 flex-1 overflow-y-auto px-1 scrollbar-thin">
          <SidebarNav alertCount={alerts.total} />
        </div>
        <p className="px-1 text-[11px] leading-relaxed text-muted-foreground/70">
          VETGUARD asiste la gestión sanitaria. No reemplaza la evaluación de un profesional veterinario.
        </p>
      </aside>

      <div className="flex min-w-0 flex-col">
        <ScrollHeader style={{ viewTransitionName: "app-header" }} className="print:hidden sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center pt-[env(safe-area-inset-top)] gap-2 border-b border-border/70 bg-background/85 px-3 backdrop-blur-md sm:gap-3 sm:px-6">
          <MobileNav header={switcher} alertCount={alerts.total} />
          <Link href="/dashboard" className="lg:hidden">
            <Logo />
          </Link>
          <form action="/search" className="relative ml-2 hidden max-w-sm flex-1 md:block" role="search">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              name="q"
              placeholder="Buscar animal, caravana, microchip, caso…"
              aria-label="Búsqueda inteligente"
              className="h-9 w-full rounded-lg border border-input bg-card/60 pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-[3px] focus:ring-ring/20"
            />
          </form>
          {ctx.org.is_demo ? (
            <Badge variant="warning" className="hidden xl:inline-flex">
              Demostración — datos ficticios
            </Badge>
          ) : null}
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <ConnectivityIndicator />
            <Button asChild variant="ghost" size="icon" className="md:hidden" aria-label="Buscar">
              <Link href="/search">
                <Search />
              </Link>
            </Button>
            {can(ctx.role, "ai:use") ? (
              <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
                <Link href="/intelligence">
                  <BrainCircuit className="text-primary" />
                  Intelligence
                </Link>
              </Button>
            ) : null}
            <Notifications
              total={alerts.total}
              critical={critical}
              items={alerts.items.map((a) => ({ id: a.id, title: a.title, detail: a.detail, severity: a.severity, href: alertHref(a) }))}
            />
            <UserMenu name={ctx.profile?.full_name ?? null} email={ctx.user.email} />
          </div>
        </ScrollHeader>
        {ctx.org.is_demo ? (
          <div className="border-b border-warning/20 bg-warning/10 px-4 py-1.5 text-center text-xs text-warning xl:hidden print:hidden">Organización de demostración: todos los datos son ficticios.</div>
        ) : null}
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">
          <PullToRefresh />
          <PageTransition>{children}</PageTransition>
        </main>
      </div>
      <BottomNav />
      <EdgeSwipeBack />
    </div>
  );
}
