"use client";

import { useState } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";

export interface MethodOption {
  id: string;
  name: string;
  kind: string;
}

/**
 * Selector de medio de pago. Si se elige efectivo y no hay caja abierta,
 * avisa que el movimiento no va a entrar en ningún arqueo.
 */
export function MethodSelect({
  methods,
  cashOpen,
  name = "method_id",
  label = "Medio de pago",
  error,
  allowEmpty,
}: {
  methods: MethodOption[];
  cashOpen: boolean;
  name?: string;
  label?: string;
  error?: string[] | string;
  /** Texto de la opción vacía (p. ej. "Todavía no se pagó"); sin él, la primera opción queda elegida. */
  allowEmpty?: string;
}) {
  const [value, setValue] = useState(allowEmpty ? "" : (methods[0]?.id ?? ""));
  const isCash = methods.find((m) => m.id === value)?.kind === "cash";
  return (
    <FormField
      label={label}
      htmlFor={name}
      error={error}
      hint={isCash && !cashOpen ? "No hay caja abierta: este movimiento en efectivo no va a entrar en ningún arqueo." : undefined}
    >
      <NativeSelect id={name} name={name} value={value} onChange={(e) => setValue(e.target.value)}>
        {allowEmpty ? <option value="">{allowEmpty}</option> : null}
        {methods.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
      </NativeSelect>
    </FormField>
  );
}
