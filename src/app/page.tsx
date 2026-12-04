import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  BarChart3,
  BrainCircuit,
  Database,
  Fingerprint,
  KeyRound,
  Lightbulb,
  Lock,
  Package,
  ScrollText,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";
import { PricingGrid } from "@/modules/marketing/pricing-grid";
import { SiteFooter, SiteHeader } from "@/modules/marketing/site-header";
import { publicPlans } from "@/server/public-plans";

export const metadata: Metadata = {
  title: "NEXUS — Your business. One intelligence.",
  description: "Plataforma de inteligencia de negocios con IA para pymes: finanzas, clientes, inventario, oportunidades y predicciones en un solo lugar.",
};

const MODULES = [
  { icon: BarChart3, title: "Panel ejecutivo", text: "Facturación, ganancia neta, gastos, ventas y clientes activos con comparación entre períodos." },
  { icon: Wallet, title: "Finanzas", text: "Ingresos y gastos por categoría, filtros, exportación y conciliación automática con las ventas." },
  { icon: Users, title: "Clientes", text: "Historial de compras, segmentación automática, notas y detección de recompra." },
  { icon: Package, title: "Inventario", text: "Costo, precio y margen por producto. El stock se mueve solo con cada venta, compra o ajuste." },
  { icon: Lightbulb, title: "Oportunidades", text: "Recomendaciones concretas, cada una con los datos que la respaldan." },
  { icon: TrendingUp, title: "Predicciones", text: "Proyección de ingresos, gastos y liquidez, siempre marcadas como estimaciones." },
];

export default async function LandingPage() {
  const [session, plans] = await Promise.all([getUser().catch(() => null), publicPlans()]);
  return (
    <div className="min-h-dvh">
      <SiteHeader signedIn={Boolean(session)} />
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 bg-grid opacity-50 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
          <div className="absolute left-1/2 top-[-12rem] size-[38rem] -translate-x-1/2 rounded-full bg-primary/25 blur-[140px] animate-pulse-glow" />
          <div className="absolute right-[-8rem] top-40 size-80 rounded-full bg-info/20 blur-[120px]" />
          <div className="relative mx-auto max-w-6xl px-5 pb-20 pt-20 text-center sm:pt-28">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary animate-fade-in">
              <BrainCircuit className="size-3.5" /> Inteligencia de negocios con IA para pymes
            </p>
            <h1 className="mx-auto mt-6 max-w-4xl text-balance text-5xl font-semibold leading-[1.05] tracking-tight sm:text-7xl animate-fade-up">
              Your business.
              <br />
              <span className="text-gradient">One intelligence.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-pretty text-lg text-muted-foreground animate-fade-up [animation-delay:80ms]">
              NEXUS une tus ventas, finanzas, clientes e inventario en una sola plataforma y los convierte en decisiones: indicadores reales, oportunidades
              respaldadas por datos y una IA que responde sobre tu negocio sin inventar cifras.
            </p>
            <div className="mt-9 flex flex-wrap justify-center gap-3 animate-fade-up [animation-delay:160ms]">
              <Button asChild size="lg">
                <Link href={session ? "/dashboard" : "/signup"}>
                  {session ? "Ir a mi panel" : "Crear cuenta gratis"} <ArrowRight />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/pricing">Ver planes</Link>
              </Button>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">Plan Free sin tarjeta. Incluye una empresa de demostración con datos ficticios para explorar.</p>

            {/* Product frame: structure only, no invented figures */}
            <div className="relative mx-auto mt-16 max-w-5xl rounded-2xl border border-border bg-card/60 p-2 text-left shadow-2xl backdrop-blur animate-fade-up [animation-delay:240ms]">
              <div className="flex items-center gap-1.5 border-b border-border px-3 py-2.5">
                <span className="size-2.5 rounded-full bg-muted" />
                <span className="size-2.5 rounded-full bg-muted" />
                <span className="size-2.5 rounded-full bg-muted" />
                <span className="ml-3 text-xs text-muted-foreground">nexus · panel</span>
              </div>
              <div className="grid gap-2 p-2 md:grid-cols-[180px_1fr]">
                <div className="hidden flex-col gap-1 rounded-xl bg-sidebar p-3 text-sm md:flex">
                  {["Inicio", "Inteligencia artificial", "Finanzas", "Clientes", "Inventario", "Oportunidades", "Predicciones", "Informes"].map((l, i) => (
                    <span key={l} className={i === 1 ? "rounded-md bg-primary/15 px-2 py-1.5 text-primary" : "px-2 py-1.5 text-muted-foreground"}>
                      {l}
                    </span>
                  ))}
                </div>
                <div className="grid gap-2 rounded-xl bg-background/60 p-4">
                  <div className="ml-auto max-w-md rounded-2xl rounded-br-sm bg-primary px-4 py-2.5 text-sm text-primary-foreground">
                    ¿Qué productos me dejan más margen y cuáles se están quedando sin stock?
                  </div>
                  <div className="max-w-xl rounded-2xl rounded-bl-sm border border-border bg-card px-4 py-3 text-sm">
                    <div className="mb-2 flex flex-wrap gap-1.5 text-[11px]">
                      {["get_product_performance", "get_inventory_status"].map((t) => (
                        <span key={t} className="rounded-full border border-border px-2 py-0.5 font-mono text-muted-foreground">
                          {t}
                        </span>
                      ))}
                    </div>
                    <p className="text-muted-foreground">
                      NEXUS AI consulta tus datos con herramientas de solo lectura y responde con las cifras reales de tu empresa. Si un dato no existe, lo dice.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Modules */}
        <section id="modulos" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
          <SectionTitle eyebrow="Módulos" title="Todo tu negocio, conectado" text="Cada venta actualiza stock, finanzas y clientes al mismo tiempo. Sin planillas sueltas." />
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="surface group rounded-2xl border border-border p-6 transition-colors hover:border-primary/40">
                <span className="flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary transition-transform group-hover:scale-105">
                  <Icon className="size-5" />
                </span>
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* AI */}
        <section id="ia" className="scroll-mt-20 border-y border-border/60 bg-sidebar/60">
          <div className="mx-auto grid max-w-6xl gap-12 px-5 py-20 lg:grid-cols-2 lg:items-center">
            <div>
              <SectionTitle align="left" eyebrow="NEXUS AI" title="Una IA que trabaja con tus datos, no con suposiciones" />
              <ul className="mt-8 grid gap-4 text-sm">
                {[
                  ["Solo datos autorizados", "Consulta únicamente la empresa activa y respeta los permisos de tu rol."],
                  ["Nunca inventa cifras", "Cada número sale de una herramienta que lee tu base de datos. Si no hay datos, lo informa."],
                  ["Estimaciones señalizadas", "Las proyecciones se presentan como estimaciones, con su método y sus límites."],
                  ["Proveedor configurable", "Funciona con Vercel AI Gateway, OpenAI o Anthropic. Las claves viven solo en el servidor."],
                ].map(([t, d]) => (
                  <li key={t} className="flex gap-3">
                    <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                    <span>
                      <span className="font-medium">{t}.</span> <span className="text-muted-foreground">{d}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="surface rounded-2xl border border-border p-6 font-mono text-xs leading-relaxed text-muted-foreground">
              <p className="text-foreground">Herramientas disponibles para la IA</p>
              <ul className="mt-3 grid gap-1.5">
                {[
                  "get_business_summary",
                  "get_monthly_trend",
                  "get_product_performance",
                  "get_expense_breakdown",
                  "get_customer_insights",
                  "get_inventory_status",
                  "get_opportunities",
                  "get_forecast",
                ].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <span className="text-primary">›</span> {t}
                  </li>
                ))}
              </ul>
              <p className="mt-4">Todas son de solo lectura y se ejecutan con la sesión del usuario.</p>
            </div>
          </div>
        </section>

        {/* Security */}
        <section id="seguridad" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20">
          <SectionTitle eyebrow="Seguridad" title="Multiempresa por diseño" text="La separación entre empresas se aplica en la base de datos, no solo en la interfaz." />
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Database, t: "Row Level Security", d: "Cada consulta se filtra por empresa en PostgreSQL. Un usuario no puede leer datos de otra empresa." },
              { icon: Fingerprint, t: "Roles", d: "Propietario, Administrador y Empleado, validados en servidor y base de datos." },
              { icon: KeyRound, t: "Claves protegidas", d: "Las claves privadas (IA, pagos, servicio) nunca llegan al navegador." },
              { icon: ScrollText, t: "Auditoría", d: "Altas, cambios y eliminaciones quedan registrados por la base de datos." },
              { icon: Lock, t: "Integridad", d: "Stock, ventas y finanzas se actualizan en transacciones atómicas." },
              { icon: ShieldCheck, t: "Pagos verificados", d: "Los planes se activan solo cuando Mercado Pago confirma el cobro." },
            ].map(({ icon: Icon, t, d }) => (
              <div key={t} className="flex gap-4 rounded-2xl border border-border p-5">
                <Icon className="mt-0.5 size-5 shrink-0 text-primary" />
                <div>
                  <h3 className="font-medium">{t}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{d}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Pricing */}
        <section className="border-t border-border/60 bg-sidebar/60">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <SectionTitle eyebrow="Precios" title="Un plan para cada etapa" text="Empezá gratis y mejorá cuando lo necesites. Cobro mensual con Mercado Pago." />
            <div className="mt-12">
              <PricingGrid plans={plans} />
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="relative overflow-hidden">
          <div className="absolute left-1/2 top-1/2 size-[30rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/20 blur-[140px]" />
          <div className="relative mx-auto max-w-3xl px-5 py-24 text-center">
            <h2 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
              Decidí con datos, <span className="text-gradient">no con intuición.</span>
            </h2>
            <p className="mt-4 text-muted-foreground">Creá tu cuenta, cargá tu empresa y obtené tus primeros indicadores hoy.</p>
            <Button asChild size="lg" className="mt-8">
              <Link href={session ? "/dashboard" : "/signup"}>
                {session ? "Ir a mi panel" : "Empezar gratis"} <ArrowRight />
              </Link>
            </Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function SectionTitle({ eyebrow, title, text, align = "center" }: { eyebrow: string; title: string; text?: string; align?: "center" | "left" }) {
  return (
    <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-xl"}>
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-primary">{eyebrow}</p>
      <h2 className="mt-3 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      {text ? <p className="mt-3 text-muted-foreground">{text}</p> : null}
    </div>
  );
}
