"use client";

import { Loader2 } from "lucide-react";
import { AnimatePresence, m } from "motion/react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { popVariants } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Botón de envío: mientras guarda, el ícono de carga aparece con un pop y el
 * texto se atenúa apenas; nunca demora el envío.
 */
export function SubmitButton({ children, pending: pendingProp, className, ...props }: React.ComponentProps<typeof Button> & { pending?: boolean }) {
  const { pending } = useFormStatus();
  const busy = pendingProp ?? pending;
  return (
    <Button type="submit" disabled={busy || props.disabled} aria-busy={busy} className={cn("disabled:opacity-80", className)} {...props}>
      <AnimatePresence initial={false} mode="popLayout">
        {busy ? (
          <m.span key="spin" className="inline-flex" variants={popVariants} initial="initial" animate="animate" exit="exit">
            <Loader2 className="animate-spin" />
          </m.span>
        ) : null}
      </AnimatePresence>
      <span className={cn("inline-flex items-center gap-2 transition-opacity duration-200", busy && "opacity-75")}>{children}</span>
    </Button>
  );
}
