"use client";

import { Loader2 } from "lucide-react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Botón de envío con estado de carga; se deshabilita mientras guarda. */
export function SubmitButton({ children, pending: pendingProp, className, ...props }: React.ComponentProps<typeof Button> & { pending?: boolean }) {
  const { pending } = useFormStatus();
  const busy = pendingProp ?? pending;
  return (
    <Button type="submit" disabled={busy || props.disabled} aria-busy={busy} className={cn("disabled:opacity-80", className)} {...props}>
      {busy ? <Loader2 className="animate-spin" /> : null}
      <span className={cn("inline-flex items-center gap-2 transition-opacity duration-200", busy && "opacity-75")}>{children}</span>
    </Button>
  );
}
