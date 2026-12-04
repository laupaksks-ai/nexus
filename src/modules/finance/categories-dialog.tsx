"use client";

import { Lock, Tags, Trash2 } from "lucide-react";
import { useRef } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { createCategoryAction, deleteCategoryAction } from "@/modules/finance/actions";
import type { Category } from "@/types/domain";

const KIND_LABEL = { income: "Ingreso", expense: "Gasto", product: "Producto" } as const;

export function CategoriesDialog({ categories, defaultKind = "expense" }: { categories: Category[]; defaultKind?: Category["kind"] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const { run, pending } = useServerAction(createCategoryAction, { onSuccess: () => formRef.current?.reset() });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline">
          <Tags /> Categorías
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Categorías</DialogTitle>
          <DialogDescription>Organizá ingresos, gastos y productos. Las categorías del sistema no se pueden eliminar.</DialogDescription>
        </DialogHeader>
        <form ref={formRef} action={(fd) => void run(fd)} className="flex flex-col gap-2 sm:flex-row">
          <Input name="name" placeholder="Nombre de la categoría" required maxLength={60} aria-label="Nombre" />
          <NativeSelect name="kind" defaultValue={defaultKind} aria-label="Tipo" className="sm:w-36">
            <option value="income">Ingreso</option>
            <option value="expense">Gasto</option>
            <option value="product">Producto</option>
          </NativeSelect>
          <SubmitButton pending={pending}>Agregar</SubmitButton>
        </form>
        <ul className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border">
          {categories.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="flex-1 truncate">{c.name}</span>
              <Badge variant={c.kind === "income" ? "success" : c.kind === "expense" ? "destructive" : "info"}>{KIND_LABEL[c.kind]}</Badge>
              {c.is_system ? (
                <Lock className="size-4 text-muted-foreground" aria-label="Categoría del sistema" />
              ) : (
                <ConfirmAction
                  title={`¿Eliminar "${c.name}"?`}
                  description="Los registros asociados quedarán sin categoría."
                  confirmLabel="Eliminar"
                  action={() => deleteCategoryAction(c.id)}
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${c.name}`}>
                      <Trash2 />
                    </Button>
                  }
                />
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
