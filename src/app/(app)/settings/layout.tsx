import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { SettingsNav } from "@/modules/settings/settings-nav";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const ctx = await requireOrg();
  const items = [
    { href: "/settings", label: "Organización" },
    { href: "/settings/profile", label: "Mi perfil" },
    { href: "/settings/members", label: "Equipo" },
    { href: "/settings/species", label: "Especies" },
    { href: "/settings/alerts", label: "Reglas de alerta" },
    { href: "/settings/protocols", label: "Protocolos" },
    ...(can(ctx.role, "audit:read") ? [{ href: "/settings/audit", label: "Auditoría" }] : []),
    ...(can(ctx.role, "data:export") ? [{ href: "/settings/backup", label: "Respaldo" }] : []),
  ];
  return (
    <>
      <PageHeader eyebrow="Configuración" title="Configuración" description={`Administrá ${ctx.org.name}, tu cuenta, el equipo, las especies, las reglas y los protocolos.`} />
      <SettingsNav items={items} />
      <div className="animate-fade-in">{children}</div>
    </>
  );
}
