import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/auth-shell";
import { getOrgContext, requireUser } from "@/lib/auth/session";
import { CreateOrgForm } from "@/modules/organizations/create-org-form";

export const metadata: Metadata = { title: "Crear empresa" };

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  await requireUser();
  const sp = await searchParams;
  const ctx = await getOrgContext();
  if (ctx && sp.new !== "1") redirect("/dashboard");
  return (
    <AuthShell
      title={ctx ? "Nueva empresa" : "Configurá tu empresa"}
      subtitle="Cada empresa tiene sus propios datos, usuarios y plan. Podés crear más después."
    >
      <CreateOrgForm />
    </AuthShell>
  );
}
