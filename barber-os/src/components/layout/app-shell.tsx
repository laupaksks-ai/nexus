import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { BottomNav, SidebarNav } from "@/components/layout/navigation";
import { TenantSwitcher, type TenantOption } from "@/components/layout/tenant-switcher";
import { UserMenu } from "@/components/layout/user-menu";
import { accessNotice } from "@/lib/access";
import { can } from "@/lib/auth/permissions";
import type { TenantContext } from "@/lib/auth/session";
import { cn } from "@/lib/utils";

export function AppShell({ ctx, children }: { ctx: TenantContext; children: ReactNode }) {
  const options: TenantOption[] = ctx.memberships.map((m) => ({ id: m.tenant.id, name: m.tenant.name, role: m.role, isDemo: m.tenant.is_demo }));
  const current = options.find((o) => o.id === ctx.tenant.id)!;
  const notice = accessNotice(ctx.access);
  const billingLink = can(ctx.role, "billing:view");

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-border bg-sidebar px-4 py-5 lg:flex">
        <Link href="/dashboard" className="px-1">
          <Logo tagline />
        </Link>
        <TenantSwitcher current={current} options={options} />
        <div className="-mx-1 flex-1 overflow-y-auto px-1 scrollbar-thin">
          <SidebarNav role={ctx.role} />
        </div>
        <p className="px-1 text-[11px] leading-relaxed text-muted-foreground/70">Tu barbería. Un sistema. Más crecimiento.</p>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-3 border-b border-border/70 bg-background/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:px-6">
          <Link href="/dashboard" className="lg:hidden" aria-label="Inicio">
            <Logo />
          </Link>
          <div className="hidden min-w-0 lg:block">
            <p className="truncate text-sm text-muted-foreground">{ctx.tenant.name}</p>
          </div>
          {ctx.tenant.is_demo ? (
            <Badge variant="warning" className="hidden sm:inline-flex">
              Demostración — datos ficticios
            </Badge>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <UserMenu name={ctx.profile?.full_name ?? null} email={ctx.user.email} />
          </div>
        </header>

        <div className="border-b border-border/70 bg-sidebar px-4 py-2 lg:hidden">
          <TenantSwitcher current={current} options={options} />
        </div>

        {notice ? (
          <div
            role="status"
            className={cn(
              "border-b px-4 py-2 text-center text-xs sm:px-6",
              notice.tone === "info" && "border-border bg-secondary/50 text-muted-foreground",
              notice.tone === "warning" && "border-warning/20 bg-warning/10 text-warning",
              notice.tone === "danger" && "border-destructive/20 bg-destructive/10 text-destructive",
            )}
          >
            {notice.text}{" "}
            {billingLink ? (
              <Link href="/settings/subscription" className="font-medium underline underline-offset-2">
                Ver suscripción
              </Link>
            ) : null}
          </div>
        ) : null}
        {ctx.tenant.is_demo ? (
          <div className="border-b border-warning/20 bg-warning/10 px-4 py-1.5 text-center text-xs text-warning sm:hidden">Barbería de demostración: todos los datos son ficticios.</div>
        ) : null}

        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">{children}</main>
      </div>
      <BottomNav role={ctx.role} />
    </div>
  );
}
