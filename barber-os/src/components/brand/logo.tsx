import { cn } from "@/lib/utils";

/** Monograma: navaja estilizada. Colores sólidos (sin ids de SVG que se dupliquen en la página). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#0a0a0a" stroke="#a1a1aa" strokeWidth="1.2" />
      <path d="M9 22.5 21.5 10a2.1 2.1 0 0 1 3 3L12 25.5" fill="none" stroke="#e4e4e7" strokeWidth="2" strokeLinecap="round" />
      <path d="M8 9h7M8 13h4" stroke="#71717a" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ tagline = false, className }: { tagline?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="text-[15px] font-semibold tracking-[0.2em] text-silver-gradient">BARBER OS</span>
        {tagline ? <span className="mt-1 text-[10px] tracking-wide text-muted-foreground">Tu barbería. Un sistema.</span> : null}
      </span>
    </span>
  );
}
