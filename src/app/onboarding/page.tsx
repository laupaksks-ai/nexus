import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/auth-shell";
import { getTenantContext, requireUser } from "@/lib/auth/session";
import { CreateTenantForm } from "@/modules/tenants/create-tenant-form";

export const metadata: Metadata = { title: "Crear tu negocio" };

export default async function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  await requireUser();
  const sp = await searchParams;
  const ctx = await getTenantContext();
  if (ctx && sp.new !== "1") redirect("/dashboard");
  return (
    <AuthShell
      title={ctx ? "Nuevo negocio" : "Configurá tu servicio técnico"}
      subtitle="Cada negocio tiene sus propios clientes, reparaciones, inventario, empleados y permisos. Empezás con 7 días de prueba gratuita."
    >
      <CreateTenantForm />
    </AuthShell>
  );
}
