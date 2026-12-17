"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { PAYMENT_KIND_LABELS } from "@/lib/labels";
import { createPaymentMethodAction, deleteCategoryAction, saveCategoryAction, togglePaymentMethodAction } from "@/modules/catalog/actions";
import type { Category, PaymentMethod } from "@/types/domain";

export function PaymentMethodsManager({ methods }: { methods: PaymentMethod[] }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const create = useServerAction(createPaymentMethodAction, {
    onSuccess: () => {
      formRef.current?.reset();
      router.refresh();
    },
  });
  const toggle = useServerAction(togglePaymentMethodAction, { onSuccess: () => router.refresh() });
  return (
    <div className="grid gap-4">
      <ul className="divide-y divide-border rounded-lg border border-border">
        {methods.map((m) => (
          <li key={m.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
            <span className={m.active ? "" : "text-muted-foreground line-through"}>{m.name}</span>
            <Badge variant="secondary">{PAYMENT_KIND_LABELS[m.kind]}</Badge>
            <Button variant="ghost" size="sm" className="ml-auto" disabled={toggle.pending} onClick={() => void toggle.run(m.id, !m.active)}>
              {m.active ? "Desactivar" : "Activar"}
            </Button>
          </li>
        ))}
      </ul>
      <form ref={formRef} action={(fd) => void create.run(fd)} className="flex flex-wrap items-end gap-2" noValidate>
        <div className="grid min-w-40 flex-1 gap-1.5">
          <label htmlFor="pm-name" className="text-xs text-muted-foreground">
            Nuevo medio de pago
          </label>
          <Input id="pm-name" name="name" placeholder="Ej.: Mercado Pago" maxLength={40} required />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="pm-kind" className="text-xs text-muted-foreground">
            Se comporta como
          </label>
          <NativeSelect id="pm-kind" name="kind" defaultValue="other">
            <option value="cash">Efectivo (entra al cajón)</option>
            <option value="transfer">Transferencia</option>
            <option value="card">Tarjeta</option>
            <option value="other">Otro (billetera, QR…)</option>
          </NativeSelect>
        </div>
        <SubmitButton pending={create.pending}>
          <Plus /> Agregar
        </SubmitButton>
      </form>
      {create.fieldErrors.name ? <p className="text-xs text-destructive">{create.fieldErrors.name[0]}</p> : null}
    </div>
  );
}

const COLORS = ["#e76624", "#338ced", "#00a888", "#c9a227", "#7c6cf0", "#4fb3d9", "#b5835a", "#8b8b8b"];

export function CategoriesManager({ categories }: { categories: Category[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const save = useServerAction(saveCategoryAction, {
    onSuccess: () => {
      setEditing(null);
      setName("");
      router.refresh();
    },
  });
  return (
    <div className="grid gap-4">
      <ul className="flex flex-wrap gap-2">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center gap-1.5 rounded-lg border border-border py-1 pl-2.5 pr-1 text-sm">
            <span className="size-2.5 rounded-full" style={{ background: c.color ?? "var(--muted-foreground)" }} />
            {c.name}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Editar ${c.name}`}
              onClick={() => {
                setEditing(c.id);
                setName(c.name);
                setColor(c.color ?? COLORS[0]);
              }}
            >
              <Pencil />
            </Button>
            <ConfirmAction
              trigger={
                <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${c.name}`}>
                  <Trash2 />
                </Button>
              }
              title={`¿Eliminar la categoría “${c.name}”?`}
              description="Sus productos quedan sin categoría; no se borra ningún producto."
              confirmLabel="Eliminar"
              action={() => deleteCategoryAction(c.id)}
              onDone={() => router.refresh()}
            />
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save.run(editing, name, color);
        }}
      >
        <div className="grid min-w-40 flex-1 gap-1.5">
          <label htmlFor="cat-name" className="text-xs text-muted-foreground">
            {editing ? "Editar categoría" : "Nueva categoría"}
          </label>
          <Input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
        </div>
        <div className="flex gap-1" role="radiogroup" aria-label="Color">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              onClick={() => setColor(c)}
              className="size-7 rounded-full border-2 transition-transform aria-checked:scale-110 aria-checked:border-foreground"
              style={{ background: c, borderColor: color === c ? undefined : "transparent" }}
            />
          ))}
        </div>
        <SubmitButton pending={save.pending}>{editing ? "Guardar" : "Agregar"}</SubmitButton>
        {editing ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setEditing(null);
              setName("");
            }}
          >
            Cancelar
          </Button>
        ) : null}
      </form>
      {save.fieldErrors.name ? <p className="text-xs text-destructive">{save.fieldErrors.name[0]}</p> : null}
    </div>
  );
}
