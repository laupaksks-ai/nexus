"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Pencil, Plus, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { savePolicyAction, setDefaultPolicyAction } from "./actions";

export interface PolicyRow {
  id: string;
  name: string;
  service_type: string | null;
  days: number;
  conditions: string | null;
  is_default: boolean;
  is_active: boolean;
}

export function PolicyManager({ policies, editable }: { policies: PolicyRow[]; editable: boolean }) {
  const router = useRouter();
  return (
    <div className="grid gap-3">
      <ul className="divide-y divide-border">
        {policies.map((p) => (
          <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
            <div className={p.is_active ? "" : "text-muted-foreground"}>
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {p.name} <span className="font-normal text-muted-foreground">· {p.days} días</span>
                {p.is_default ? <Badge>Por defecto</Badge> : null}
                {!p.is_active ? <Badge variant="outline">Inactiva</Badge> : null}
              </p>
              {p.service_type ? <p className="text-xs text-muted-foreground">Para: {p.service_type}</p> : null}
              {p.conditions ? <p className="mt-1 line-clamp-2 max-w-2xl text-xs text-muted-foreground">{p.conditions}</p> : null}
            </div>
            {editable ? (
              <div className="flex gap-1">
                {!p.is_default && p.is_active ? (
                  <ConfirmAction
                    trigger={
                      <Button variant="ghost" size="sm">
                        <Star /> Usar por defecto
                      </Button>
                    }
                    title={`¿Usar “${p.name}” por defecto?`}
                    description="Se preselecciona en las órdenes nuevas. Las órdenes existentes no cambian."
                    confirmLabel="Usar por defecto"
                    destructive={false}
                    action={() => setDefaultPolicyAction(p.id)}
                    onDone={() => router.refresh()}
                  />
                ) : null}
                <PolicyDialog
                  policy={p}
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Editar ${p.name}`}>
                      <Pencil />
                    </Button>
                  }
                />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <PolicyDialog
          trigger={
            <Button variant="outline" size="sm" className="w-fit">
              <Plus /> Nueva política
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

function PolicyDialog({ policy, trigger }: { policy?: PolicyRow; trigger: ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(savePolicyAction.bind(null, policy?.id ?? null));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{policy ? "Editar política" : "Nueva política de garantía"}</DialogTitle>
          <DialogDescription>Los cambios aplican a las órdenes que se entreguen después. Las garantías ya emitidas conservan sus condiciones.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3 sm:grid-cols-2"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <FormField label="Nombre" htmlFor="pol-name" error={fieldErrors.name}>
            <Input id="pol-name" name="name" defaultValue={policy?.name} maxLength={80} placeholder="Cambio de módulo" />
          </FormField>
          <FormField label="Días" htmlFor="pol-days" error={fieldErrors.days}>
            <Input id="pol-days" name="days" inputMode="numeric" defaultValue={policy?.days ?? 30} />
          </FormField>
          <FormField label="Tipo de servicio (opcional)" htmlFor="pol-service" error={fieldErrors.service_type} className="sm:col-span-2">
            <Input id="pol-service" name="service_type" defaultValue={policy?.service_type ?? ""} maxLength={80} />
          </FormField>
          <FormField label="Condiciones" htmlFor="pol-conditions" error={fieldErrors.conditions} className="sm:col-span-2">
            <Textarea id="pol-conditions" name="conditions" rows={5} defaultValue={policy?.conditions ?? ""} maxLength={4000} />
          </FormField>
          {policy ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="is_active" defaultChecked={policy.is_active} className="size-4 accent-[var(--primary)]" />
              Activa {policy.is_default ? "(si la desactivás, las órdenes nuevas quedan sin garantía por defecto)" : ""}
            </label>
          ) : null}
          <div className="sm:col-span-2">
            <SubmitButton pending={pending}>Guardar</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
