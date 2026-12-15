import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  BrainCircuit,
  ClipboardList,
  Globe,
  MessageCircle,
  Package,
  ShieldCheck,
  Users,
  Wallet,
  Workflow,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "NEXUS REPAIR 2.0 — Gestión para servicios técnicos de celulares",
  description:
    "Órdenes de reparación, clientes, inventario, caja y garantías para servicios técnicos de celulares, con permisos por empleado y datos aislados por negocio.",
};

/**
 * Módulos del producto. `soon` marca lo que todavía no está disponible en
 * esta versión: no se promete lo que no existe.
 */
const MODULES = [
  { icon: ClipboardList, title: "Reparaciones", text: "Órdenes con número único, estados, historial, fotos, firma del cliente, repuestos, pagos y comprobante en PDF.", soon: false },
  { icon: Users, title: "Clientes", text: "Historial por cliente, deudas, preferencias de contacto, consentimiento y detección de duplicados.", soon: false },
  { icon: Package, title: "Inventario", text: "Repuestos con stock mínimo, costo promedio, movimientos auditados y descuento automático al usarlos en una reparación.", soon: false },
  { icon: Wallet, title: "Finanzas y caja", text: "Pagos parciales, egresos, cierres de caja y ganancia real: facturación, costos y caja, cada uno por separado.", soon: true },
  { icon: BadgeCheck, title: "Garantías", text: "Políticas por tipo de servicio, vencimientos y reclamos asociados a cada reparación.", soon: false },
  { icon: Globe, title: "Portal del cliente", text: "Seguimiento de la reparación con un enlace seguro y con vencimiento, sin exponer datos internos.", soon: true },
  { icon: MessageCircle, title: "WhatsApp", text: "Avisos de recepción, presupuesto y equipo listo con plantillas aprobadas, solo con consentimiento.", soon: true },
  { icon: Workflow, title: "Automatizaciones", text: "Reglas por evento con cola, reintentos y registro de errores.", soon: true },
  { icon: BrainCircuit, title: "Nexus AI", text: "Preguntale a tu negocio en lenguaje natural. Responde con tus datos reales y nunca inventa cifras.", soon: true },
  { icon: BarChart3, title: "Reportes", text: "Evolución de facturación, rentabilidad por servicio y comparación entre períodos.", soon: true },
  { icon: ShieldCheck, title: "Empleados y permisos", text: "Propietario, administrador, técnico, recepcionista y contador, con permisos aplicados en la base de datos.", soon: false },
];

export default async function LandingPage() {
  const session = await getUser().catch(() => null);
  const cta = session ? { href: "/dashboard", label: "Ir al panel" } : { href: "/signup", label: "Probar gratis 7 días" };
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" aria-label="NEXUS REPAIR, inicio">
            <Logo />
          </Link>
          <nav className="flex items-center gap-2">
            {session ? null : (
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">Ingresar</Link>
              </Button>
            )}
            <Button asChild size="sm">
              <Link href={cta.href}>{cta.label}</Link>
            </Button>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden border-b border-border/60">
          <div className="absolute inset-0 bg-grid opacity-50 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
          <div className="absolute left-1/2 top-0 size-[520px] -translate-x-1/2 rounded-full bg-primary/20 blur-[140px]" />
          <div className="relative mx-auto max-w-4xl px-5 py-24 text-center sm:py-32">
            <p className="text-xs font-medium uppercase tracking-[0.28em] text-brand">NEXUS REPAIR 2.0</p>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl">
              Control total de tu <span className="text-gradient">servicio técnico.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-base text-muted-foreground sm:text-lg">
              Reparaciones, clientes, repuestos, caja y garantías en una plataforma pensada para el mostrador. Cada negocio con sus datos aislados y cada
              empleado con los permisos justos.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button asChild size="lg" className="glow-primary">
                <Link href={cta.href}>
                  {cta.label} <ArrowRight />
                </Link>
              </Button>
              {session ? null : (
                <Button asChild size="lg" variant="outline">
                  <Link href="/login">Ya tengo cuenta</Link>
                </Button>
              )}
            </div>
            <p className="mt-4 text-xs text-muted-foreground">Sin tarjeta para empezar. Al terminar la prueba, tus datos quedan disponibles en solo lectura.</p>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Todo el taller en un solo lugar</h2>
          <p className="mt-2 max-w-2xl text-muted-foreground">Los módulos marcados como “Próximamente” se están construyendo y se habilitan en las próximas versiones.</p>
          <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map(({ icon: Icon, title, text, soon }) => (
              <div key={title} className="bg-card p-6">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-brand">
                    <Icon className="size-[18px]" />
                  </span>
                  {soon ? <Badge variant="outline">Próximamente</Badge> : null}
                </div>
                <h3 className="mt-4 font-medium">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-8 text-xs text-muted-foreground sm:flex-row">
          <Logo />
          <p>© {new Date().getFullYear()} NEXUS REPAIR 2.0 · Control total. Reparaciones inteligentes.</p>
        </div>
      </footer>
    </div>
  );
}
