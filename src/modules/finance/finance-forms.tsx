"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MinusCircle, PlusCircle, Tags, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { formatMoney } from "@/lib/format";
import { createFinanceCategoryAction, createFinanceMovementAction, deleteFinanceCategoryAction, voidFinanceMovementAction } from "@/modules/finance/actions";
import type { PaymentKind } from "@/types/domain";

export interface FinanceCategory {
  id: string;
  name: string;
  kind: "income" | "expense";
  system_key: string | null;
}

const KIND = {
  income: { title: "Nuevo ingreso", label: "Ingreso", icon: PlusCircle, hint: "Plata que entra al negocio y no viene de una venta (ej.: aporte, reintegro, alquiler de un espacio)." },
  expense: { title: "Nuevo egreso", label: "Egreso", icon: MinusCircle, hint: "Gastos del negocio: alquiler, luz, internet, sueldos, impuestos…" },
} as const;

export function FinanceMovementDialog({
  kind,
  categories,
  methods,
  sessions,
  today,
}: {
  kind: "income" | "expense";
  categories: FinanceCategory[];
  methods: { id: string; name: string; kind: PaymentKind }[];
  sessions: { id: string; label: string }[];
  today: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [methodId, setMethodId] = useState("");
  const [fromCash, setFromCash] = useState(false);
  const meta = KIND[kind];
  // Las ventas entran solas: no se cargan a mano como ingreso.
  const cats = categories.filter((c) => c.kind === kind && c.system_key !== "sales");
  const isCash = methods.find((m) => m.id === methodId)?.kind === "cash";
  const save = useServerAction(createFinanceMovementAction, {
    onSuccess: () => {
      setOpen(false);
      setFromCash(false);
      router.refresh();
    },
  });
  const Icon = meta.icon;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={kind === "expense" ? "default" : "outline"}>
          <Icon /> {meta.label}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{meta.title}</DialogTitle>
          <DialogDescription>{meta.hint}</DialogDescription>
        </DialogHeader>
        <form action={(fd) => void save.run(fd)} className="grid gap-4 sm:grid-cols-2" noValidate>
          <input type="hidden" name="kind" value={kind} />
          <FormField label="Importe" htmlFor={`fin-amount-${kind}`} error={save.fieldErrors.amount}>
            <Input id={`fin-amount-${kind}`} name="amount" inputMode="decimal" placeholder="0,00" autoFocus />
          </FormField>
          <FormField label="Fecha" htmlFor={`fin-date-${kind}`} error={save.fieldErrors.occurred_on}>
            <Input id={`fin-date-${kind}`} name="occurred_on" type="date" defaultValue={today} max={today} />
          </FormField>
          <FormField label="Categoría" htmlFor={`fin-cat-${kind}`} error={save.fieldErrors.category_id} className="sm:col-span-2">
            <NativeSelect id={`fin-cat-${kind}`} name="category_id" defaultValue={cats.find((c) => c.system_key === (kind === "income" ? "other_income" : "other_expense"))?.id ?? cats[0]?.id}>
              {cats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Detalle" htmlFor={`fin-desc-${kind}`} error={save.fieldErrors.description} className="sm:col-span-2">
            <Input id={`fin-desc-${kind}`} name="description" maxLength={300} placeholder={kind === "expense" ? "Ej.: Factura de luz de noviembre" : "Ej.: Reintegro del seguro"} />
          </FormField>
          <FormField label="Medio" htmlFor={`fin-method-${kind}`} className="sm:col-span-2">
            <NativeSelect id={`fin-method-${kind}`} name="method_id" value={methodId} onChange={(e) => setMethodId(e.target.value)}>
              <option value="">Sin especificar</option>
              {methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          {isCash ? (
            <label className="flex items-start gap-3 text-sm sm:col-span-2">
              <input type="checkbox" name="from_cash" checked={fromCash} onChange={(e) => setFromCash(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>
                <span className="font-medium">{kind === "expense" ? "El efectivo sale de la caja" : "El efectivo entra a la caja"}</span>
                <span className="block text-xs text-muted-foreground">{sessions.length ? "Se registra también en el cajón abierto." : "No hay una caja abierta."}</span>
              </span>
            </label>
          ) : null}
          {isCash && fromCash && sessions.length > 1 ? (
            <FormField label="Caja" htmlFor={`fin-session-${kind}`} className="sm:col-span-2">
              <NativeSelect id={`fin-session-${kind}`} name="session_id">
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : isCash && fromCash && sessions.length === 1 ? (
            <input type="hidden" name="session_id" value={sessions[0].id} />
          ) : null}
          <DialogFooter className="sm:col-span-2">
            <SubmitButton pending={save.pending}>Registrar</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function VoidFinanceButton({ id, description, amount }: { id: string; description: string; amount: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const run = useServerAction(voidFinanceMovementAction, {
    onSuccess: () => {
      setOpen(false);
      router.refresh();
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Anular ${description}`} title="Anular">
          <Undo2 />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Anular movimiento</DialogTitle>
          <DialogDescription>
            “{description}” por {formatMoney(amount)}. No se borra: se registra un movimiento inverso con tu usuario y el motivo. Si salió de la caja, la caja tiene que seguir abierta.
          </DialogDescription>
        </DialogHeader>
        <form action={(fd) => void run.run(fd)} className="grid gap-4" noValidate>
          <input type="hidden" name="id" value={id} />
          <FormField label="Motivo" htmlFor={`void-${id}`} error={run.fieldErrors.reason}>
            <Input id={`void-${id}`} name="reason" maxLength={300} placeholder="Ej.: se cargó dos veces" autoFocus />
          </FormField>
          <DialogFooter>
            <SubmitButton pending={run.pending} variant="destructive">
              Anular
            </SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function FinanceCategoriesDialog({ categories }: { categories: FinanceCategory[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const create = useServerAction(createFinanceCategoryAction, { onSuccess: () => router.refresh() });
  const remove = useServerAction(deleteFinanceCategoryAction, { onSuccess: () => router.refresh() });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Tags /> Categorías
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Categorías de ingresos y egresos</DialogTitle>
          <DialogDescription>Las del sistema no se pueden borrar. Una categoría usada en algún movimiento tampoco.</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-72 gap-3 overflow-y-auto">
          {(["expense", "income"] as const).map((k) => (
            <div key={k}>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{k === "expense" ? "Egresos" : "Ingresos"}</p>
              <ul className="grid gap-1">
                {categories
                  .filter((c) => c.kind === k)
                  .map((c) => (
                    <li key={c.id} className="flex items-center justify-between rounded-md px-2 py-1 text-sm hover:bg-accent/50">
                      <span>{c.name}</span>
                      {c.system_key ? (
                        <span className="text-xs text-muted-foreground">Del sistema</span>
                      ) : (
                        <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${c.name}`} disabled={remove.pending} onClick={() => void remove.run(c.id)}>
                          <Trash2 />
                        </Button>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
        <form
          action={async (fd) => {
            const r = await create.run(fd);
            if (r.ok) (document.getElementById("new-fin-cat") as HTMLInputElement | null)?.form?.reset();
          }}
          className="grid grid-cols-[1fr_auto_auto] items-end gap-2 border-t border-border pt-4"
          noValidate
        >
          <FormField label="Nueva categoría" htmlFor="new-fin-cat" error={create.fieldErrors.name}>
            <Input id="new-fin-cat" name="name" maxLength={60} placeholder="Ej.: Mantenimiento" />
          </FormField>
          <NativeSelect name="kind" defaultValue="expense" aria-label="Tipo" className="w-28">
            <option value="expense">Egreso</option>
            <option value="income">Ingreso</option>
          </NativeSelect>
          <SubmitButton pending={create.pending}>Agregar</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
