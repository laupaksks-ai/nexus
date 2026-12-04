"use client";

import { Loader2 } from "lucide-react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

export function SubmitButton({ children, pending: pendingProp, ...props }: React.ComponentProps<typeof Button> & { pending?: boolean }) {
  const { pending } = useFormStatus();
  const busy = pendingProp ?? pending;
  return (
    <Button type="submit" disabled={busy || props.disabled} aria-busy={busy} {...props}>
      {busy ? <Loader2 className="animate-spin" /> : null}
      {children}
    </Button>
  );
}
