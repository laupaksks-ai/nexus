import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { SettingsNav } from "@/modules/settings/settings-nav";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const ctx = await requireOrg();
  const items = [
    { href: "/settings", label: "Empresa" },
    { href: "/settings/profile", label: "Mi perfil" },
    { href: "/settings/members", label: "Equipo" },
    { href: "/settings/billing", label: "Plan y facturación" },
    ...(can(ctx.role, "audit:read") ? [{ href: "/settings/audit", label: "Auditoría" }] : []),
  ];
  return (
    <>
      <PageHeader eyebrow="Configuración" title="Configuración" description={`Administrá ${ctx.org.name}, tu cuenta, el equipo y la suscripción.`} />
      <SettingsNav items={items} />
      <div className="animate-fade-in">{children}</div>
    </>
  );
}
