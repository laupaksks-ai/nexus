import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, BarChart3, Boxes, BrainCircuit, HandCoins, Receipt, ShieldCheck, ShoppingCart, Smartphone, Truck, Vault, Wallet } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "KIOSKO NEXUS — Gestión comercial inteligente",
  description: "Punto de venta rápido, stock, caja, finanzas, proveedores, fiados y análisis para kioscos y pequeños comercios de Argentina.",
};

const MODULES = [
  { icon: ShoppingCart, title: "Punto de venta veloz", text: "Lector de códigos, búsqueda instantánea, pagos combinados, vuelto automático y comprobante interno." },
  { icon: Boxes, title: "Stock que cierra", text: "Cada venta, compra y ajuste mueve el stock con historial auditable. Lotes y vencimientos por FEFO." },
  { icon: Vault, title: "Caja y arqueo", text: "Apertura, retiros, gastos y cierre con efectivo esperado contra contado. Las diferencias quedan registradas." },
  { icon: Wallet, title: "Ganancia real", text: "Separa facturación, costo, ganancia bruta, gastos y efectivo disponible. Nada de confundir ventas con ganancia." },
  { icon: Truck, title: "Proveedores y compras", text: "Recepción de mercadería, actualización de costos y comparación de precios entre proveedores." },
  { icon: HandCoins, title: "Fiados bajo control", text: "Cuenta corriente por cliente, límites, vencimientos y pagos parciales." },
  { icon: BarChart3, title: "Estadísticas", text: "Más vendidos, márgenes, ventas por hora y día, rotación y productos sin movimiento." },
  { icon: BrainCircuit, title: "NEXUS AI", text: "Preguntale a tu negocio en lenguaje natural. Responde con tus datos reales, nunca inventa cifras." },
  { icon: ShieldCheck, title: "Seguro y multiusuario", text: "Roles con permisos configurables, auditoría y datos aislados por comercio." },
];

export default async function LandingPage() {
  const session = await getUser().catch(() => null);
  const cta = session ? { href: "/dashboard", label: "Ir al sistema" } : { href: "/signup", label: "Crear cuenta" };
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Link href="/" aria-label="KIOSKO NEXUS, inicio">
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
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 bg-grid opacity-40 [mask-image:radial-gradient(ellipse_at_top,black,transparent_70%)]" />
          <div className="absolute left-1/2 top-[-14rem] size-[40rem] -translate-x-1/2 rounded-full bg-primary/20 blur-[150px]" />
          <div className="relative mx-auto max-w-6xl px-5 pb-20 pt-20 text-center sm:pt-28">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-medium text-primary animate-fade-in">
              <Receipt className="size-3.5" /> Hecho para kioscos de Argentina
            </p>
            <h1 className="mx-auto mt-6 max-w-4xl text-balance text-5xl font-semibold leading-[1.05] tracking-tight sm:text-7xl animate-fade-up">
              Vendé rápido. <span className="text-gradient">Sabé cuánto ganás.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-pretty text-lg text-muted-foreground animate-fade-up [animation-delay:80ms]">
              KIOSKO NEXUS reúne caja, stock, compras, fiados y finanzas en un solo sistema, conectado de punta a punta: cada venta descuenta stock, mueve la caja y actualiza
              tus números al instante.
            </p>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3 animate-fade-up [animation-delay:140ms]">
              <Button asChild size="lg">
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
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="surface rounded-2xl border border-border p-6 transition-colors hover:border-primary/30">
                <span className="flex size-10 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </span>
                <h3 className="mt-4 font-medium">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-20">
          <div className="grid gap-6 rounded-3xl border border-border bg-card/50 p-8 md:grid-cols-3 md:p-10">
            <div className="md:col-span-1">
              <Smartphone className="size-6 text-primary" />
              <h2 className="mt-3 text-2xl font-semibold tracking-tight">En la PC, la tablet o el celular</h2>
            </div>
            <ul className="grid gap-3 text-sm text-muted-foreground md:col-span-2 sm:grid-cols-2">
              <li>· Instalable como aplicación (PWA).</li>
              <li>· Funciona con lectores de código de barras USB o Bluetooth.</li>
              <li>· Escaneo con la cámara del celular.</li>
              <li>· Pesos argentinos, fechas DD/MM/AAAA y horario de Córdoba.</li>
              <li>· Modo oscuro y claro.</li>
              <li>· Roles: Administrador, Encargado y Empleado.</li>
            </ul>
          </div>
          <p className="mx-auto mt-10 max-w-3xl text-center text-xs leading-relaxed text-muted-foreground">
            KIOSKO NEXUS emite comprobantes internos, que no son válidos como factura. La facturación electrónica (ARCA) se habilitará cuando su integración esté implementada y
            verificada.
          </p>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-8 text-xs text-muted-foreground sm:flex-row">
          <Logo />
          <p>© {new Date().getFullYear()} KIOSKO NEXUS · Gestión comercial inteligente</p>
        </div>
      </footer>
    </div>
  );
}
