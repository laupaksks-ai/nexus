/** Marca la sesión antes de pintar; va en el layout raíz con strategy="beforeInteractive". */
export const SPLASH_SCRIPT = `try{if(sessionStorage.getItem("nx-splash"))document.documentElement.classList.add("nx-no-splash");else sessionStorage.setItem("nx-splash","1")}catch(e){}`;

/**
 * Pantalla de bienvenida al abrir la app: la marca aparece, se dibuja la "N"
 * y todo se desvanece. Es solo CSS, así que nunca bloquea: a los ~1,3 s
 * desaparece aunque la página siga cargando. Una vez por sesión.
 */
export function Splash() {
  return (
    <div className="nx-splash" aria-hidden>
      <div className="nx-splash-logo">
        <span className="nx-splash-glow" />
        <svg viewBox="0 0 32 32" className="relative size-20">
          <defs>
            <linearGradient id="nx-splash-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="oklch(0.68 0.2 25)" />
              <stop offset="1" stopColor="oklch(0.48 0.2 25)" />
            </linearGradient>
          </defs>
          <rect x="1.25" y="1.25" width="29.5" height="29.5" rx="8" fill="oklch(0.16 0.01 20)" stroke="oklch(0.53 0.205 25 / 0.55)" strokeWidth="1" />
          <path
            className="nx-splash-pulse"
            pathLength={1}
            d="M10 22.5V9.5l12 13V9.5"
            fill="none"
            stroke="url(#nx-splash-g)"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="9.5" r="2" fill="oklch(0.97 0 0)" />
        </svg>
      </div>
      <div className="nx-splash-brand">
        <span className="text-[13px] font-semibold tracking-[0.32em] text-foreground/90">NEXUS REPAIR</span>
        <span className="mt-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Control total · 2.0</span>
      </div>
    </div>
  );
}
