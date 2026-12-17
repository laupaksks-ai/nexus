import type { Metadata } from "next";
import { WifiOff } from "lucide-react";

export const metadata: Metadata = { title: "Sin conexión" };
export const dynamic = "force-static";

/** Página de reserva del service worker cuando no hay conexión. */
export default function OfflinePage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-grid px-6">
      <div className="max-w-md text-center">
        <WifiOff className="mx-auto mb-4 size-10 text-warning" />
        <h1 className="text-2xl font-semibold">Sin conexión</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          KIOSKO NEXUS necesita conexión para registrar ventas: así el stock, la caja y las finanzas quedan siempre consistentes. Revisá el Wi-Fi o los datos móviles y volvé a intentar.
        </p>
        <a href="/pos" className="mt-6 inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">
          Reintentar
        </a>
      </div>
    </main>
  );
}
