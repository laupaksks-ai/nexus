"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { createMethodAction, setMethodActiveAction, updateMethodAction } from "./actions";
import { METHOD_KIND_LABELS, METHOD_KINDS, type MethodKind } from "./schema";

export interface MethodRow {
  id: string;
  name: string;
  kind: MethodKind;
  is_active: boolean;
}

export function MethodManager({ methods, editable }: { methods: MethodRow[]; editable: boolean }) {
  const router = useRouter();
  const create = useServerAction(createMethodAction);
  return (
    <div className="grid gap-5">
      <ul className="divide-y divide-border">
        {methods.map((m) => (
          <MethodItem key={m.id} method={m} editable={editable} />
        ))}
      </ul>
      {editable ? (
        <form
          noValidate
          className="grid gap-3 rounded-lg border border-dashed border-border p-4 sm:grid-cols-[180px_1fr_auto] sm:items-end"
          action={async (fd) => {
            if ((await create.run(fd)).ok) router.refresh();
          }}
        >
          <FormField label="Tipo" htmlFor="kind" error={create.fieldErrors.kind}>
            <NativeSelect id="kind" name="kind" defaultValue="transfer">
              {METHOD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {METHOD_KIND_LABELS[k]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Nombre" htmlFor="name" error={create.fieldErrors.name} hint="Ej.: Transferencia Banco Nación, Cuenta DNI.">
            <Input id="name" name="name" maxLength={40} required />
          </FormField>
          <SubmitButton pending={create.pending}>
            <Plus /> Agregar
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

function MethodItem({ method, editable }: { method: MethodRow; editable: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [toggling, startToggle] = useTransition();
  const rename = useServerAction(updateMethodAction.bind(null, method.id));

  if (editing) {
    return (
      <li className="py-2.5">
        <form
          noValidate
          className="flex items-start gap-2"
          action={async (fd) => {
            if ((await rename.run(fd)).ok) {
              setEditing(false);
              router.refresh();
            }
          }}
        >
          <FormField label="Nombre" htmlFor={`name-${method.id}`} error={rename.fieldErrors.name} className="flex-1">
            <Input id={`name-${method.id}`} name="name" defaultValue={method.name} maxLength={40} autoFocus />
          </FormField>
          <SubmitButton pending={rename.pending} size="icon" aria-label="Guardar" className="mt-6">
            <Check />
          </SubmitButton>
          <Button type="button" variant="ghost" size="icon" aria-label="Cancelar" className="mt-6" onClick={() => setEditing(false)}>
            <X />
          </Button>
        </form>
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <div className={method.is_active ? "" : "text-muted-foreground"}>
        <span className="font-medium">{method.name}</span>
        <span className="ml-2 text-xs text-muted-foreground">{METHOD_KIND_LABELS[method.kind]}</span>
        {method.kind === "cash" ? <span className="block text-xs text-muted-foreground">Entra en el arqueo de caja.</span> : null}
      </div>
      <div className="flex items-center gap-2">
        {method.is_active ? null : <Badge variant="outline">Inactivo</Badge>}
        {editable ? (
          <>
            <Button variant="ghost" size="icon-sm" aria-label={`Renombrar ${method.name}`} onClick={() => setEditing(true)}>
              <Pencil />
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={toggling}
              onClick={() =>
                startToggle(async () => {
                  const r = await setMethodActiveAction(method.id, !method.is_active);
                  if (r.ok) {
                    toast.success(r.message);
                    router.refresh();
                  } else toast.error(r.error);
                })
              }
            >
              {method.is_active ? "Desactivar" : "Activar"}
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}
