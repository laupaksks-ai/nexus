"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { createExpenseAction } from "./actions";
import { MethodSelect, type MethodOption } from "./method-select";
import { EXPENSE_CATEGORY_LABELS, MANUAL_EXPENSE_CATEGORIES, SCOPE_LABELS } from "./schema";

export function ExpenseDialog({ methods, suppliers, cashOpen, today }: { methods: MethodOption[]; suppliers: { id: string; name: string }[]; cashOpen: boolean; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(createExpenseAction);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> Registrar gasto
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Registrar gasto</DialogTitle>
          <DialogDescription>Las compras de repuestos se cargan en Compras, porque además ingresan stock.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3 sm:grid-cols-2"
          action={async (fd) => {
            if ((await run(fd)).ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <FormField label="Descripción" htmlFor="description" error={fieldErrors.description} className="sm:col-span-2">
            <Input id="description" name="description" maxLength={200} required autoFocus placeholder="Alquiler de diciembre" />
          </FormField>
          <FormField label="Categoría" htmlFor="category" error={fieldErrors.category}>
            <NativeSelect id="category" name="category" defaultValue="other">
              {MANUAL_EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {EXPENSE_CATEGORY_LABELS[c]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Importe" htmlFor="amount" error={fieldErrors.amount}>
            <Input id="amount" name="amount" inputMode="decimal" required />
          </FormField>
          <MethodSelect methods={methods} cashOpen={cashOpen} error={fieldErrors.method_id} />
          <FormField label="Fecha" htmlFor="spent_on" error={fieldErrors.spent_on}>
            <Input id="spent_on" name="spent_on" type="date" defaultValue={today} max={today} required />
          </FormField>
          <FormField label="Alcance" htmlFor="scope" error={fieldErrors.scope} hint="Los gastos personales no restan de la ganancia del negocio.">
            <NativeSelect id="scope" name="scope" defaultValue="business">
              {(["business", "personal"] as const).map((s) => (
                <option key={s} value={s}>
                  {SCOPE_LABELS[s]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField label="Proveedor (opcional)" htmlFor="supplier_id" error={fieldErrors.supplier_id}>
            <NativeSelect id="supplier_id" name="supplier_id" defaultValue="">
              <option value="">Ninguno</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <div className="sm:col-span-2">
            <SubmitButton pending={pending}>Registrar gasto</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
