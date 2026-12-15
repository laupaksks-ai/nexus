import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";

/** Marco de las páginas públicas de una barbería (reserva y gestión del turno). */
export function PublicShell({ name, subtitle, demo, children }: { name: string; subtitle?: string | null; demo?: boolean; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col px-4 py-8 sm:py-12">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{name}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p> : null}
        {demo ? (
          <p className="mt-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
            Barbería de demostración con datos ficticios. Los turnos reservados acá no son reales.
          </p>
        ) : null}
      </header>
      <div className="flex-1">{children}</div>
      <footer className="mt-10 flex items-center justify-center gap-2 text-xs text-muted-foreground">
        <LogoMark className="size-4" />
        <span>
          Reservas con{" "}
          <Link href="/" className="hover:text-foreground">
            BARBER OS
          </Link>{" "}
          ·{" "}
          <Link href="/privacidad" className="hover:text-foreground">
            Privacidad
          </Link>
        </span>
      </footer>
    </main>
  );
}
