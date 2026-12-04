import Link from "next/link";
import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MobileNav } from "@/components/layout/mobile-nav";
import { OrgSwitcher, type OrgOption } from "@/components/layout/org-switcher";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { UserMenu } from "@/components/layout/user-menu";
import type { OrgContext } from "@/lib/auth/session";
import { PLAN_LABELS } from "@/lib/plans";

export function AppShell({ ctx, children }: { ctx: OrgContext; children: ReactNode }) {
  const options: OrgOption[] = ctx.memberships.map((m) => ({ id: m.org.id, name: m.org.name, role: m.role, isDemo: m.org.is_demo }));
  const current = options.find((o) => o.id === ctx.org.id)!;
  const switcher = <OrgSwitcher current={current} options={options} planLabel={PLAN_LABELS[ctx.plan]} />;

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr] print:block">
      <aside className="print:hidden sticky top-0 hidden h-dvh flex-col gap-6 border-r border-border bg-sidebar px-4 py-5 lg:flex">
        <Link href="/dashboard" className="px-1">
          <Logo />
        </Link>
        {switcher}
        <div className="-mx-1 flex-1 overflow-y-auto px-1 scrollbar-thin">
          <SidebarNav />
        </div>
        {ctx.plan === "free" && ctx.role === "owner" ? (
          <div className="relative overflow-hidden rounded-xl border border-primary/30 bg-primary/10 p-4">
            <div className="absolute -right-6 -top-6 size-20 rounded-full bg-primary/40 blur-2xl" />
            <p className="relative text-sm font-medium">Desbloqueá NEXUS Pro</p>
            <p className="relative mt-1 text-xs text-muted-foreground">Predicciones, más IA y más usuarios.</p>
            <Button asChild size="sm" className="relative mt-3 w-full">
              <Link href="/settings/billing">
                <Sparkles />
                Ver planes
              </Link>
            </Button>
          </div>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="print:hidden sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border/70 bg-background/75 px-4 backdrop-blur-xl sm:px-6">
          <MobileNav header={switcher} />
          <Link href="/dashboard" className="lg:hidden">
            <Logo />
          </Link>
          {ctx.org.is_demo ? (
            <Badge variant="warning" className="hidden sm:inline-flex">
              Empresa de demostración — datos ficticios
            </Badge>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <Button asChild variant="outline" size="sm" className="hidden sm:inline-flex">
              <Link href="/ai">
                <Sparkles className="text-primary" />
                Preguntar a NEXUS AI
              </Link>
            </Button>
            <UserMenu name={ctx.profile?.full_name ?? null} email={ctx.user.email} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
