import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/auth-shell";
import { getOrgContext, requireUser } from "@/lib/auth/session";
import { CreateOrgForm } from "@/modules/organizations/create-org-form";

export const metadata: Metadata = { title: "Crear comercio" };

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  await requireUser();
  const sp = await searchParams;
  const ctx = await getOrgContext();
  if (ctx && sp.new !== "1") redirect("/dashboard");
  return (
    <AuthShell
      title={ctx ? "Nuevo comercio" : "Configurá tu comercio"}
      subtitle="Cada comercio tiene sus propios productos, cajas, usuarios y permisos. Si te invitaron a uno existente, abrí el enlace de invitación."
    >
      <CreateOrgForm />
    </AuthShell>
  );
}
