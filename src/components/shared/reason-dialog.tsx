"use client";

import { useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import type { ActionResult } from "@/lib/errors";

/**
 * Diálogo para acciones que exigen un motivo (cancelar, eliminar, anular).
 * `children` agrega campos extra al formulario (p. ej. "devolver al stock").
 */
export function ReasonDialog({
  trigger,
  title,
  description,
  confirmLabel,
  action,
  onDone,
  children,
  destructive = true,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  action: (formData: FormData) => Promise<ActionResult<unknown>>;
  onDone?: () => void;
  children?: ReactNode;
  destructive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(action);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) {
              setOpen(false);
              onDone?.();
            }
          }}
        >
          <FormField label="Motivo" htmlFor="reason" error={fieldErrors.reason}>
            <Textarea id="reason" name="reason" rows={3} required minLength={3} maxLength={300} />
          </FormField>
          {children}
          <SubmitButton pending={pending} variant={destructive ? "destructive" : "default"}>
            {confirmLabel}
          </SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
