"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-20 text-center">
      <span className="flex size-12 items-center justify-center rounded-full border border-destructive/30 bg-destructive/10 text-destructive">
        <AlertTriangle className="size-5" />
      </span>
      <div>
        <h1 className="text-lg font-semibold">No pudimos cargar esta pantalla</h1>
        <p className="mt-1 text-sm text-muted-foreground">Puede ser un problema de conexión. Tus datos no se modificaron.</p>
        {error.digest ? <p className="mt-2 font-mono text-[11px] text-muted-foreground">Código: {error.digest}</p> : null}
      </div>
      <Button onClick={reset} variant="outline">
        <RotateCcw /> Reintentar
      </Button>
    </div>
  );
}
