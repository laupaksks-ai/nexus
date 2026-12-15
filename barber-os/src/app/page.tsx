import Link from "next/link";
import { ArrowRight, CalendarCheck2, Check, LineChart, ShieldCheck, Smartphone, Users, Wallet } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/env";
import { formatMoney } from "@/lib/format";
import { getActivePlans } from "@/server/plans";

const FEATURES = [
  { icon: LineChart, title: "Panel en tiempo real", text: "Facturación, ocupación y comparación con períodos anteriores.", ready: true },
  { icon: ShieldCheck, title: "Datos protegidos", text: "Cada barbería aislada, accesos por rol y auditoría completa.", ready: true },
  { icon: Smartphone, title: "Desde el celular", text: "Pensado para atender: las acciones frecuentes a pocos toques.", ready: true },
  { icon: CalendarCheck2, title: "Reservas online", text: "Tus clientes eligen servicio, barbero y horario. Sin dobles turnos.", ready: false },
  { icon: Users, title: "Clientes", text: "Historial, preferencias, frecuencia y consentimiento en una ficha.", ready: false },
  { icon: Wallet, title: "Caja y comisiones", text: "Cobros, cierres de caja y comisiones calculadas por barbero.", ready: false },
];

export default async function HomePage() {
  const [session, plans] = await Promise.all([isSupabaseConfigured() ? getUser() : null, getActivePlans()]);
  return (
    <div className="relative min-h-dvh overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-60 [mask-image:radial-gradient(ellipse_at_top,black,transparent_65%)]" />
      <div className="pointer-events-none absolute left-1/2 top-[-12rem] size-[42rem] -translate-x-1/2 rounded-full bg-white/[0.07] blur-[140px]" />

      <header className="relative mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-2">
          {session ? (
            <Button asChild size="sm">
              <Link href="/dashboard">
                Ir al panel <ArrowRight />
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">Ingresar</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/signup">Probar gratis</Link>
              </Button>
            </>
          )}
        </nav>
      </header>

      <main className="relative">
        <section className="mx-auto max-w-4xl px-5 pb-20 pt-16 text-center sm:px-8 sm:pt-24">
          <p className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3 py-1 text-xs text-muted-foreground">
            Hecho para barberías de Argentina
          </p>
          <h1 className="text-balance text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
            Tu barbería. Un sistema.
            <br />
            <span className="text-silver-gradient">Más crecimiento.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-balance text-base text-muted-foreground sm:text-lg">
            BARBER OS reúne reservas, agenda, clientes, caja y comisiones en una plataforma premium que funciona en la compu, la tablet y el celular.
          </p>
          <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href={session ? "/dashboard" : "/signup"}>
                {session ? "Ir al panel" : "Empezar la prueba gratuita"} <ArrowRight />
              </Link>
            </Button>
            {!session ? (
              <Button asChild size="lg" variant="outline">
                <Link href="/login">Ya tengo cuenta</Link>
              </Button>
            ) : null}
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
          <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text, ready }) => (
              <div key={title} className="surface rounded-2xl border border-border p-6">
                <div className="flex items-center justify-between">
                  <span className="flex size-10 items-center justify-center rounded-xl border border-border bg-secondary">
                    <Icon className="size-5 text-silver" />
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] ${ready ? "border-success/30 text-success" : "border-border text-muted-foreground"}`}>
                    {ready ? "Disponible" : "Próximamente"}
                  </span>
                </div>
                <h3 className="mt-4 font-medium">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-muted-foreground">
            BARBER OS se lanza por etapas. Las funciones se habilitan a medida que se completan y prueban.
          </p>
        </section>

        {plans.length ? (
          <section id="planes" className="mx-auto max-w-6xl px-5 pb-28 sm:px-8">
            <h2 className="text-center text-3xl font-semibold tracking-tight">Planes</h2>
            <p className="mt-2 text-center text-sm text-muted-foreground">Precios finales en pesos argentinos, por mes. Probá gratis antes de elegir.</p>
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {plans.map((p) => (
                <div key={p.id} className={`surface flex flex-col rounded-2xl border p-6 ${p.code === "pro" ? "ring-silver border-silver/30" : "border-border"}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-semibold tracking-wide">{p.name}</h3>
                    {p.trial_days ? <span className="text-xs text-muted-foreground">{p.trial_days} días gratis</span> : null}
                  </div>
                  <p className="mt-4 text-3xl font-semibold tabular">
                    {formatMoney(p.price, p.currency)}
                    <span className="text-sm font-normal text-muted-foreground"> /{p.billing_interval === "month" ? "mes" : "año"}</span>
                  </p>
                  {p.description ? <p className="mt-2 text-sm text-muted-foreground">{p.description}</p> : null}
                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {p.features.map((f) => (
                      <li key={f} className="flex gap-2">
                        <Check className="mt-0.5 size-4 shrink-0 text-silver" />
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </main>

      <footer className="relative border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 py-8 text-xs text-muted-foreground sm:flex-row sm:px-8">
          <p>© {new Date().getFullYear()} BARBER OS</p>
          <nav className="flex gap-4">
            <Link href="/privacidad" className="hover:text-foreground">
              Privacidad
            </Link>
            <Link href="/terminos" className="hover:text-foreground">
              Términos
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
