"use client";

import { Toaster as Sonner } from "sonner";

/** Íconos que se dibujan al aparecer: confirman la acción sin distraer. */
function DrawIcon({ tone, d }: { tone: string; d: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`vg-toast-icon size-5 ${tone}`} aria-hidden>
      <circle cx="12" cy="12" r="10" className="vg-toast-ring" fill="none" stroke="currentColor" strokeWidth="1.8" pathLength={1} />
      <path d={d} className="vg-toast-mark" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" pathLength={1} />
    </svg>
  );
}

export function Toaster() {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      // En el celular, los avisos aparecen por encima de la barra inferior.
      mobileOffset={{ bottom: "calc(5.25rem + env(safe-area-inset-bottom))", left: 12, right: 12 }}
      gap={10}
      duration={3200}
      icons={{
        success: <DrawIcon tone="text-primary" d="M7.5 12.5l3 3 6-6.5" />,
        error: <DrawIcon tone="text-destructive" d="M9 9l6 6M15 9l-6 6" />,
        warning: <DrawIcon tone="text-warning" d="M12 7.5v5.5M12 16.5v.01" />,
        info: <DrawIcon tone="text-info" d="M12 11v5.5M12 7.5v.01" />,
      }}
      toastOptions={{
        classNames: {
          toast: "!bg-popover/95 !backdrop-blur-md !text-popover-foreground !border-border !rounded-xl !shadow-2xl",
          description: "!text-muted-foreground",
        },
      }}
    />
  );
}
