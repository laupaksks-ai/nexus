import { cn } from "@/lib/utils";

/** Escudo con pulso: protección + vigilancia sanitaria. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <defs>
        <linearGradient id="vg-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.8 0.15 163)" />
          <stop offset="1" stopColor="oklch(0.6 0.12 190)" />
        </linearGradient>
      </defs>
      <path d="M16 2.5 4.5 7v8.2c0 7 4.9 12.6 11.5 14.3 6.6-1.7 11.5-7.3 11.5-14.3V7L16 2.5Z" fill="url(#vg-g)" />
      <path
        d="M8.5 16.5h4l2-4.5 3 8 2-3.5h4"
        fill="none"
        stroke="oklch(0.16 0.03 255)"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ className, tagline = false }: { className?: string; tagline?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="flex flex-col leading-none">
        <span className="text-[15px] font-semibold tracking-[0.2em]">VETGUARD</span>
        {tagline ? <span className="mt-1 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Animal Health Intelligence</span> : null}
      </span>
    </span>
  );
}
