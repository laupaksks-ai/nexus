import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { SettingsNav } from "@/modules/settings/settings-nav";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const ctx = await requireOrg();
  const items = [
    ...(can(ctx, "settings:manage") ? [{ href: "/settings", label: "Comercio" }] : []),
    { href: "/settings/profile", label: "Mi perfil" },
    ...(can(ctx, "members:manage") ? [{ href: "/settings/members", label: "Usuarios" }] : []),
    ...(can(ctx, "members:manage") ? [{ href: "/settings/permissions", label: "Permisos" }] : []),
    ...(can(ctx, "settings:manage") ? [{ href: "/settings/payments", label: "Medios de pago y categorías" }] : []),
    ...(can(ctx, "audit:view") ? [{ href: "/settings/audit", label: "Auditoría" }] : []),
  ];
  return (
    <>
      <PageHeader eyebrow="Configuración" title="Configuración" description={`Datos y reglas de ${ctx.org.name}, usuarios, permisos y tu cuenta.`} />
      <SettingsNav items={items} />
      <div className="animate-fade-in">{children}</div>
    </>
  );
}
