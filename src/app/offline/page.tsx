import type { Metadata } from "next";
import { WifiOff } from "lucide-react";

export const metadata: Metadata = { title: "Sin conexión" };
export const dynamic = "force-static";

/** Página de reserva del service worker cuando una pantalla no está disponible sin conexión. */
export default function OfflinePage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-grid px-6">
      <div className="max-w-md text-center">
        <WifiOff className="mx-auto mb-4 size-10 text-warning" />
        <h1 className="text-2xl font-semibold">Sin conexión</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Esta pantalla necesita conexión. Sin señal podés seguir trabajando en el modo campo: identificar animales de la copia descargada y registrar inspecciones, observaciones y casos, que se envían al volver la conexión.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">VETGUARD Intelligence no está disponible sin conexión.</p>
        {/* Enlaces <a> a propósito: navegación completa para que el service worker sirva las pantallas guardadas. */}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <a href="/field" className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
            Ir al modo campo
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- navegación completa intencional (ver arriba) */}
          <a href="/inspections/new" className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium">
            Nueva inspección
          </a>
        </div>
      </div>
    </main>
  );
}
