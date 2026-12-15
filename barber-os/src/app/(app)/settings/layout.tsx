import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { SettingsNav } from "@/modules/settings-nav";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const ctx = await requireTenant();
  const items = [
    { href: "/settings", label: "Barbería" },
    { href: "/settings/booking", label: "Reservas" },
    { href: "/settings/team", label: "Accesos" },
    ...(can(ctx.role, "billing:view") ? [{ href: "/settings/subscription", label: "Suscripción" }] : []),
    ...(can(ctx.role, "audit:view") ? [{ href: "/settings/audit", label: "Auditoría" }] : []),
    { href: "/settings/profile", label: "Mi perfil" },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title="Configuración" description={ctx.tenant.name} />
      <SettingsNav items={items} />
      {children}
    </div>
  );
}
