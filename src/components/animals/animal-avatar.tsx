import { PawPrint } from "lucide-react";
import { cn } from "@/lib/utils";

/** Foto del animal (URL firmada) o un marcador neutro. */
export function AnimalAvatar({ url, name, className }: { url?: string | null; name: string; className?: string }) {
  return (
    <span className={cn("relative inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted text-muted-foreground", className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL firmada de Storage, de corta duración
        <img src={url} alt={`Foto de ${name}`} className="size-full object-cover" loading="lazy" />
      ) : (
        <PawPrint className="size-1/2" aria-hidden />
      )}
    </span>
  );
}
