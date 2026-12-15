"use client";

import { useCallback, useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/errors";

/**
 * Runs a server action, surfaces success/error toasts and exposes field errors.
 */
export function useServerAction<TArgs extends unknown[], TData>(
  action: (...args: TArgs) => Promise<ActionResult<TData>>,
  opts: { successMessage?: string; onSuccess?: (data: TData) => void } = {},
) {
  const [pending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const { successMessage, onSuccess } = opts;

  const run = useCallback(
    (...args: TArgs) =>
      new Promise<ActionResult<TData>>((resolve) => {
        startTransition(async () => {
          try {
            const result = await action(...args);
            if (result.ok) {
              setFieldErrors({});
              const msg = result.message ?? successMessage;
              if (msg) toast.success(msg);
              onSuccess?.(result.data);
            } else {
              setFieldErrors(result.fieldErrors ?? {});
              toast.error(result.error);
            }
            resolve(result);
          } catch (error) {
            console.error(error);
            const result = { ok: false as const, error: "No se pudo conectar con el servidor." };
            toast.error(result.error);
            resolve(result);
          }
        });
      }),
    [action, successMessage, onSuccess],
  );

  return { run, pending, fieldErrors, setFieldErrors };
}
