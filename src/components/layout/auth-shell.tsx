import Link from "next/link";
import type { ReactNode } from "react";
import { ShieldCheck, Smartphone, Wrench } from "lucide-react";
import { Logo } from "@/components/brand/logo";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden overflow-hidden border-r border-border bg-sidebar lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="absolute inset-0 bg-grid opacity-60 [mask-image:radial-gradient(ellipse_at_top_left,black,transparent_70%)]" />
        <div className="absolute -left-24 top-1/3 size-96 rounded-full bg-primary/25 blur-[120px]" />
        <div className="absolute bottom-0 right-0 size-80 rounded-full bg-primary/10 blur-[120px]" />
        <Link href="/" className="relative">
          <Logo tagline />
        </Link>
        <div className="relative max-w-md space-y-8">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">
            Tu servicio técnico, <span className="text-gradient">bajo control total.</span>
          </h2>
          <ul className="space-y-4 text-sm text-muted-foreground">
            {[
              { icon: Wrench, text: "Órdenes de reparación, repuestos, pagos y garantías en un solo lugar." },
              { icon: Smartphone, text: "Pensado para usar en el mostrador desde el celular o la computadora." },
              { icon: ShieldCheck, text: "Cada negocio con sus datos aislados, permisos por empleado y auditoría." },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3">
                <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-brand">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-muted-foreground">© {new Date().getFullYear()} NEXUS REPAIR 2.0 · Control total. Reparaciones inteligentes.</p>
      </aside>
      <section className="flex flex-col items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm animate-fade-up">
          <Link href="/" className="mb-10 inline-block lg:hidden">
            <Logo />
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle ? <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p> : null}
          <div className="mt-8">{children}</div>
          {footer ? <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div> : null}
        </div>
      </section>
    </main>
  );
}
