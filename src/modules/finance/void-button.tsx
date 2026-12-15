"use client";

import { useRouter } from "next/navigation";
import { Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReasonDialog } from "@/components/shared/reason-dialog";
import type { ActionResult } from "@/lib/errors";

/** Botón "Anular" con motivo obligatorio para gastos, ventas y compras. */
export function VoidButton({
  action,
  title,
  description,
  label = "Anular",
  compact = false,
}: {
  action: (fd: FormData) => Promise<ActionResult<unknown>>;
  title: string;
  description: string;
  label?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  return (
    <ReasonDialog
      trigger={
        compact ? (
          <Button variant="ghost" size="icon-sm" aria-label={title}>
            <Ban />
          </Button>
        ) : (
          <Button variant="outline">
            <Ban /> {label}
          </Button>
        )
      }
      title={title}
      description={description}
      confirmLabel={label}
      action={action}
      onDone={() => router.refresh()}
    />
  );
}
