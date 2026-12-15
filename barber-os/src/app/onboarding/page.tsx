import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { Card } from "@/components/ui/card";
import { getTenantContext, requireUser } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { CreateDemoButton, CreateTenantForm } from "@/modules/tenants/tenant-forms";

export const metadata: Metadata = { title: "Creá tu barbería" };

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  await requireUser();
  const [ctx, sp] = await Promise.all([getTenantContext(), searchParams]);
  if (ctx && sp.new !== "1") redirect("/dashboard");
  const hasDemo = ctx?.memberships.some((m) => m.tenant.is_demo) ?? false;

  return (
    <main className="relative min-h-dvh overflow-hidden px-5 py-10 sm:py-16">
      <div className="pointer-events-none absolute left-1/2 top-[-10rem] size-[36rem] -translate-x-1/2 rounded-full bg-white/[0.06] blur-[140px]" />
      <div className="relative mx-auto w-full max-w-xl animate-fade-up">
        <div className="flex items-center justify-between">
          <Logo />
          {ctx ? (
            <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
              Volver al panel
            </Link>
          ) : null}
        </div>
        <h1 className="mt-10 text-3xl font-semibold tracking-tight">Creá tu barbería</h1>
        <p className="mt-2 text-sm text-muted-foreground">Empezás con una prueba gratuita. Podés cambiar todos estos datos después.</p>
        <Card className="mt-8 p-6">
          <CreateTenantForm appUrl={publicEnv().NEXT_PUBLIC_APP_URL} />
        </Card>
        {!hasDemo ? (
          <div className="mt-6 grid gap-2 text-center">
            <p className="text-xs text-muted-foreground">¿Preferís mirar primero? Creamos una barbería aparte, marcada como demostración y con datos ficticios.</p>
            <CreateDemoButton />
          </div>
        ) : null}
      </div>
    </main>
  );
}
