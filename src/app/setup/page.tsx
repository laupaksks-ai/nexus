import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CheckCircle2, Circle } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { isSupabaseConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Configuración inicial" };

/**
 * Shown only while the deployment lacks the required Supabase variables.
 * Lists which variables are present (never their values). Once configured,
 * this page is unreachable.
 */
export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (isSupabaseConfigured()) redirect("/");
  const vars: { name: string; required: boolean; desc: string }[] = [
    { name: "NEXT_PUBLIC_SUPABASE_URL", required: true, desc: "URL del proyecto de Supabase." },
    { name: "NEXT_PUBLIC_SUPABASE_ANON_KEY", required: true, desc: "Clave pública (anon) del proyecto." },
    { name: "NEXT_PUBLIC_APP_URL", required: false, desc: "URL pública de la app (enlaces de invitación y retorno de pagos)." },
    { name: "SUPABASE_SERVICE_ROLE_KEY", required: false, desc: "Solo servidor. Necesaria para facturación (webhooks)." },
    { name: "AI_PROVIDER / AI_*_API_KEY", required: false, desc: "Proveedor de IA para NEXUS AI (gateway, openai o anthropic)." },
    { name: "MERCADOPAGO_ACCESS_TOKEN / MERCADOPAGO_WEBHOOK_SECRET", required: false, desc: "Cobro de suscripciones con Mercado Pago." },
  ];
  const present = (name: string) => name.split(" / ").some((n) => (n.includes("*") ? ["AI_GATEWAY_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"].some((k) => process.env[k]) : Boolean(process.env[n])));
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden px-5 py-16">
      <div className="absolute left-1/2 top-0 size-[32rem] -translate-x-1/2 rounded-full bg-primary/20 blur-[140px]" />
      <div className="relative w-full max-w-2xl">
        <Logo />
        <h1 className="mt-8 text-3xl font-semibold tracking-tight">Configuración inicial requerida</h1>
        <p className="mt-2 text-muted-foreground">
          Esta instalación de NEXUS todavía no está conectada a una base de datos. Definí las variables de entorno (por ejemplo en <code className="font-mono text-sm">.env.local</code> o en
          el panel de tu proveedor de hosting) y reiniciá el servidor. El paso a paso está en el <code className="font-mono text-sm">README.md</code>.
        </p>
        <ul className="mt-8 divide-y divide-border rounded-2xl border border-border bg-card/60">
          {vars.map((v) => {
            const ok = present(v.name);
            return (
              <li key={v.name} className="flex gap-3 p-4">
                {ok ? <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-success" /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" />}
                <div className="min-w-0">
                  <p className="break-all font-mono text-sm">
                    {v.name} {v.required ? <span className="ml-1 font-sans text-xs text-warning">obligatoria</span> : <span className="ml-1 font-sans text-xs text-muted-foreground">opcional</span>}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{v.desc}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <ol className="mt-8 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>Creá un proyecto en supabase.com y copiá la URL y la clave anon (Project Settings → API).</li>
          <li>
            Aplicá las migraciones de <code className="font-mono">supabase/migrations</code> con <code className="font-mono">supabase db push</code>.
          </li>
          <li>Completá las variables y reiniciá la app.</li>
        </ol>
      </div>
    </main>
  );
}
