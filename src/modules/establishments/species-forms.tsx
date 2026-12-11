"use client";

import { useRouter } from "next/navigation";
import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { saveSpeciesAction, toggleSpeciesAction } from "@/modules/establishments/actions";

export function SpeciesForm() {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const { run, pending, fieldErrors } = useServerAction(saveSpeciesAction, {
    onSuccess: () => {
      ref.current?.reset();
      router.refresh();
    },
  });
  return (
    <form ref={ref} action={(fd) => void run(fd)} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" noValidate>
      <FormField label="Nombre" htmlFor="sp-name" error={fieldErrors.name}>
        <Input id="sp-name" name="name" required maxLength={60} placeholder="Ej.: Porcino" />
      </FormField>
      <FormField label="Código" htmlFor="sp-code" error={fieldErrors.code}>
        <Input id="sp-code" name="code" required maxLength={30} placeholder="porcine" className="font-mono" />
      </FormField>
      <SubmitButton pending={pending}>Agregar</SubmitButton>
    </form>
  );
}

export function SpeciesToggle({ id, active }: { id: string; active: boolean }) {
  const router = useRouter();
  const { run, pending } = useServerAction(toggleSpeciesAction, { onSuccess: () => router.refresh() });
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => void run(id, !active)}>
      {active ? "Desactivar" : "Activar"}
    </Button>
  );
}
