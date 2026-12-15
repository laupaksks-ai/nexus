import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { SectionNav } from "@/components/shared/section-nav";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const ctx = await requireTenant();
  const items = [
    { href: "/settings", label: "Negocio" },
    { href: "/settings/profile", label: "Mi perfil" },
    { href: "/settings/members", label: "Empleados" },
    ...(can(ctx.role, "settings:manage")
      ? [
          { href: "/settings/warranties", label: "Garantías" },
          { href: "/settings/payment-methods", label: "Medios de pago" },
          { href: "/settings/whatsapp", label: "WhatsApp" },
        ]
      : []),
    { href: "/settings/subscription", label: "Suscripción" },
    ...(can(ctx.role, "audit:read") ? [{ href: "/settings/audit", label: "Auditoría" }] : []),
  ];
  return (
    <>
      <PageHeader eyebrow="Configuración" title="Configuración" description={`Datos de ${ctx.tenant.name}, tu cuenta, empleados, permisos y suscripción.`} />
      <SectionNav items={items} label="Secciones de configuración" />
      <div className="animate-fade-in">{children}</div>
    </>
  );
}
