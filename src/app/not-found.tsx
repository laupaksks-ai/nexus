import Link from "next/link";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-grid px-6">
      <div className="text-center">
        <Compass className="mx-auto mb-4 size-10 text-primary" />
        <h1 className="text-2xl font-semibold">Página no encontrada</h1>
        <p className="mt-2 text-sm text-muted-foreground">El recurso no existe o no tenés acceso a él.</p>
        <Button asChild className="mt-6">
          <Link href="/dashboard">Volver al inicio</Link>
        </Button>
      </div>
    </main>
  );
}
