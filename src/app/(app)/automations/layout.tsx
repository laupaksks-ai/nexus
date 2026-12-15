import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { SectionNav } from "@/components/shared/section-nav";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";

export default async function AutomationsLayout({ children }: LayoutProps<"/automations">) {
  const ctx = await requireTenant(["automations:manage", "messages:send"]);
  const { data: wa } = await ctx.supabase.from("whatsapp_accounts").select("status").eq("tenant_id", ctx.tenant.id).maybeSingle();
  const manage = can(ctx.role, "automations:manage");
  const items = [
    ...(manage
      ? [
          { href: "/automations", label: "Reglas" },
          { href: "/automations/templates", label: "Plantillas" },
        ]
      : []),
    { href: "/automations/messages", label: "Mensajes" },
  ];
  return (
    <>
      <PageHeader
        eyebrow="Comunicación"
        title="Automatizaciones"
        description="Avisos por WhatsApp cuando cambia una orden, recordatorios de retiro y de garantía, y el historial de todo lo enviado."
      />
      {wa?.status !== "connected" ? (
        <div className="mb-5 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
          <span className="font-medium text-warning">WhatsApp no está conectado:</span>{" "}
          <span className="text-muted-foreground">las reglas no envían mensajes hasta que se conecte la cuenta del negocio.</span>{" "}
          {can(ctx.role, "settings:manage") ? (
            <Link href="/settings/whatsapp" className="font-medium text-brand underline-offset-4 hover:underline">
              Conectar WhatsApp
            </Link>
          ) : (
            <span className="text-muted-foreground">Pedile a un administrador que lo configure.</span>
          )}
        </div>
      ) : null}
      {items.length > 1 ? <SectionNav items={items} label="Secciones de automatizaciones" /> : null}
      <div className="animate-fade-in">{children}</div>
    </>
  );
}
