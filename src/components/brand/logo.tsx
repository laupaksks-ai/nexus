import { cn } from "@/lib/utils";

/**
 * Marca NEXUS: una "N" de trazo continuo (circuito) con un nodo encendido,
 * en rojo sangre sobre negro.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <defs>
        <linearGradient id="nx-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.68 0.2 25)" />
          <stop offset="1" stopColor="oklch(0.48 0.2 25)" />
        </linearGradient>
      </defs>
      <rect x="1.25" y="1.25" width="29.5" height="29.5" rx="8" fill="oklch(0.16 0.01 20)" stroke="oklch(0.53 0.205 25 / 0.55)" strokeWidth="1" />
      <path d="M10 22.5V9.5l12 13V9.5" fill="none" stroke="url(#nx-g)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="22" cy="9.5" r="2" fill="oklch(0.97 0 0)" />
    </svg>
  );
}

export function Logo({ className, tagline = false }: { className?: string; tagline?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="text-[15px] font-semibold tracking-[0.22em]">
          NEXUS <span className="text-brand">REPAIR</span>
        </span>
        {tagline ? <span className="mt-1 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Control total · 2.0</span> : null}
      </span>
    </span>
  );
}
