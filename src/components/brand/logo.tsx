import { cn } from "@/lib/utils";

/** Marca: mostrador/kiosco estilizado con un nodo de red (NEXUS) en verde. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <defs>
        <linearGradient id="kn-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.82 0.17 155)" />
          <stop offset="1" stopColor="oklch(0.62 0.14 175)" />
        </linearGradient>
      </defs>
      <rect x="2.5" y="2.5" width="27" height="27" rx="8" fill="url(#kn-g)" />
      <path d="M9.5 22V10l13 12V10" fill="none" stroke="oklch(0.17 0.03 165)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="22.5" cy="10" r="2.4" fill="oklch(0.17 0.03 165)" />
    </svg>
  );
}

export function Logo({ className, tagline = false }: { className?: string; tagline?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="text-[14px] font-semibold tracking-[0.16em]">
          KIOSKO <span className="text-primary">NEXUS</span>
        </span>
        {tagline ? <span className="mt-1 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Gestión comercial inteligente</span> : null}
      </span>
    </span>
  );
}
