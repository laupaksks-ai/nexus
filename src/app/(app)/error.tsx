"use client";

import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-destructive/30 bg-destructive/5 px-6 py-16 text-center">
      <AlertTriangle className="size-8 text-destructive" />
      <div>
        <p className="font-medium">No pudimos cargar esta sección</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Verificá tu conexión e intentá nuevamente.{error.digest ? ` (ref: ${error.digest})` : ""}
        </p>
      </div>
      <Button onClick={reset} variant="outline">
        Reintentar
      </Button>
    </div>
  );
}
