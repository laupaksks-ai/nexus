import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/auth-shell";
import { getOrgContext, requireUser } from "@/lib/auth/session";
import { CreateOrgForm } from "@/modules/organizations/create-org-form";
import { CreateDemoButton } from "@/modules/demo/create-demo-button";

export const metadata: Metadata = { title: "Crear organización" };

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  await requireUser();
  const sp = await searchParams;
  const ctx = await getOrgContext();
  if (ctx && sp.new !== "1") redirect("/dashboard");
  return (
    <AuthShell
      title={ctx ? "Nueva organización" : "Configurá tu organización"}
      subtitle="Un establecimiento, dependencia, clínica o equipo de trabajo. Cada organización tiene sus propios animales, usuarios y permisos."
    >
      <CreateOrgForm />
      <div className="mt-8 rounded-xl border border-border bg-card/50 p-4">
        <p className="text-sm font-medium">¿Querés recorrer el sistema primero?</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Creamos una organización aparte, claramente marcada como demostración, con animales, inspecciones y casos 100 % ficticios.
        </p>
        <div className="mt-3">
          <CreateDemoButton />
        </div>
      </div>
    </AuthShell>
  );
}
