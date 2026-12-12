/** Marca la sesión antes de pintar; va en el layout raíz con strategy="beforeInteractive". */
export const SPLASH_SCRIPT = `try{if(sessionStorage.getItem("vg-splash"))document.documentElement.classList.add("vg-no-splash");else sessionStorage.setItem("vg-splash","1")}catch(e){}`;

/**
 * Pantalla de bienvenida al abrir la app (como Instagram): el escudo aparece,
 * se dibuja el pulso y todo se desvanece. Es solo CSS, así que nunca bloquea:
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
                <stop offset="0" stopColor="oklch(0.8 0.15 163)" />
                <stop offset="1" stopColor="oklch(0.6 0.12 190)" />
              </linearGradient>
            </defs>
            <path d="M16 2.5 4.5 7v8.2c0 7 4.9 12.6 11.5 14.3 6.6-1.7 11.5-7.3 11.5-14.3V7L16 2.5Z" fill="url(#vg-splash-g)" />
            <path
              className="vg-splash-pulse"
              pathLength={1}
              d="M8.5 16.5h4l2-4.5 3 8 2-3.5h4"
              fill="none"
              stroke="oklch(0.16 0.03 255)"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div className="vg-splash-brand">
          <span className="text-[13px] font-semibold tracking-[0.32em] text-foreground/90">VETGUARD</span>
          <span className="mt-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Animal Health Intelligence</span>
        </div>
      </div>
    </>
  );
}
