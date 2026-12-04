import type { Metadata } from "next";
import { getUser } from "@/lib/auth/session";
import { PricingGrid } from "@/modules/marketing/pricing-grid";
import { SiteFooter, SiteHeader } from "@/modules/marketing/site-header";
import { publicPlans } from "@/server/public-plans";

export const metadata: Metadata = { title: "Precios" };

const FAQ = [
  ["¿Cómo se cobra?", "Mediante una suscripción mensual de Mercado Pago (tarjeta de crédito, débito o dinero en cuenta). El plan se activa cuando Mercado Pago confirma el cobro."],
  ["¿Puedo cancelar?", "Sí, en cualquier momento desde Configuración → Plan y facturación. La empresa vuelve al plan Free y tus datos se conservan."],
  ["¿Qué pasa si llego a un límite?", "NEXUS te avisa y bloquea solo la acción que supera el límite (por ejemplo, invitar otro usuario). Nunca se borran datos."],
  ["¿La empresa de demostración consume mi plan?", "No. Es una empresa separada, marcada como demostración y con datos ficticios, que no cuenta para los límites de registros."],
];

export default async function PricingPage() {
  const [session, plans] = await Promise.all([getUser().catch(() => null), publicPlans()]);
  return (
    <div className="min-h-dvh">
      <SiteHeader signedIn={Boolean(session)} />
      <main className="mx-auto max-w-6xl px-5 py-20">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-medium uppercase tracking-[0.16em] text-primary">Precios</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight sm:text-5xl">Planes simples, límites claros</h1>
          <p className="mt-3 text-muted-foreground">Precios mensuales en pesos argentinos.</p>
        </div>
        <div className="mt-14">
          <PricingGrid plans={plans} />
        </div>
        <div className="mx-auto mt-20 max-w-3xl">
          <h2 className="text-xl font-semibold">Preguntas frecuentes</h2>
          <dl className="mt-6 divide-y divide-border">
            {FAQ.map(([q, a]) => (
              <div key={q} className="py-4">
                <dt className="font-medium">{q}</dt>
                <dd className="mt-1 text-sm text-muted-foreground">{a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
