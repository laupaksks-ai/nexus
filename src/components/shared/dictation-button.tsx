"use client";

import { Mic, MicOff } from "lucide-react";
import { toast } from "sonner";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { useDictation } from "@/hooks/use-dictation";
import { cn } from "@/lib/utils";

/** Agrega al campo el texto dictado. */
export function DictationButton({ onText, className }: { onText: (text: string) => void; className?: string }) {
  const d = useDictation(onText);
  useEffect(() => {
    if (d.error) toast.error(d.error);
  }, [d.error]);
  if (!d.supported) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant={d.listening ? "destructive" : "ghost"}
      onClick={d.toggle}
      aria-pressed={d.listening}
      aria-label={d.listening ? "Detener dictado" : "Dictar por voz"}
      className={cn(d.listening && "animate-pulse", className)}
    >
      {d.listening ? <MicOff /> : <Mic />}
      {d.listening ? "Escuchando…" : "Dictar"}
    </Button>
  );
}
