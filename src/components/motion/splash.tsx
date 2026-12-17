/** Marca la sesión antes de pintar; va en el layout raíz con strategy="beforeInteractive". */
export const SPLASH_SCRIPT = `try{if(sessionStorage.getItem("vg-splash"))document.documentElement.classList.add("vg-no-splash");else sessionStorage.setItem("vg-splash","1")}catch(e){}`;

/**
 * Pantalla de bienvenida al abrir la app (como Instagram): la marca aparece,
 * se dibuja la N y todo se desvanece. Es solo CSS, así que nunca bloquea:
 * a los ~1,3 s desaparece aunque la página siga cargando.
 * Se muestra una vez por sesión (al abrir la app), no en cada recarga.
 */
export function Splash() {
  return (
    <>
      <div className="vg-splash" aria-hidden>
        <div className="vg-splash-logo">
          <span className="vg-splash-glow" />
          <svg viewBox="0 0 32 32" className="relative size-20">
            <defs>
              <linearGradient id="vg-splash-g" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="oklch(0.82 0.17 155)" />
                <stop offset="1" stopColor="oklch(0.62 0.14 175)" />
              </linearGradient>
            </defs>
            <rect x="2.5" y="2.5" width="27" height="27" rx="8" fill="url(#vg-splash-g)" />
            <path
              className="vg-splash-pulse"
              pathLength={1}
              d="M9.5 22V10l13 12V10"
              fill="none"
              stroke="oklch(0.17 0.03 165)"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div className="vg-splash-brand">
          <span className="text-[13px] font-semibold tracking-[0.28em] text-foreground/90">KIOSKO NEXUS</span>
          <span className="mt-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Gestión comercial inteligente</span>
        </div>
      </div>
    </>
  );
}
