"use client";

import { useRef } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatDateTime } from "@/lib/format";
import { addCustomerNoteAction, deleteCustomerNoteAction } from "@/modules/customers/actions";

export interface NoteView {
  id: string;
  body: string;
  created_at: string;
  author: string;
  canDelete: boolean;
}

export function CustomerNotes({ customerId, notes }: { customerId: string; notes: NoteView[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const { run, pending, fieldErrors } = useServerAction(addCustomerNoteAction, { onSuccess: () => formRef.current?.reset() });
  return (
    <div className="grid gap-4">
      <form ref={formRef} action={(fd) => void run(fd)} className="grid gap-2">
        <input type="hidden" name="customer_id" value={customerId} />
        <Textarea name="body" placeholder="Agregá una nota interna (visible solo para tu equipo)…" maxLength={4000} aria-invalid={Boolean(fieldErrors.body)} aria-label="Nota" />
        <div className="flex justify-end">
          <SubmitButton pending={pending} size="sm">
            Guardar nota
          </SubmitButton>
        </div>
      </form>
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin notas todavía.</p>
      ) : (
        <ul className="grid gap-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-border/70 bg-background/40 p-3 text-sm">
              <p className="whitespace-pre-wrap">{n.body}</p>
              <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {n.author} · {formatDateTime(n.created_at)}
                </span>
                {n.canDelete ? (
                  <ConfirmAction
                    title="¿Eliminar nota?"
                    description="Esta acción no se puede deshacer."
                    confirmLabel="Eliminar"
                    action={() => deleteCustomerNoteAction(n.id, customerId)}
                    trigger={
                      <Button variant="ghost" size="icon-sm" aria-label="Eliminar nota">
                        <Trash2 />
                      </Button>
                    }
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
