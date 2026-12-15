"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { deleteCategoryAction, saveCategoryAction, saveSupplierAction, setSupplierArchivedAction } from "./actions";

export function CategoryManager({ categories, editable }: { categories: { id: string; name: string; products: number }[]; editable: boolean }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(saveCategoryAction.bind(null, null));
  return (
    <div className="grid gap-3">
      <ul className="divide-y divide-border text-sm">
        {categories.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 py-2">
            <span>
              {c.name} <span className="text-xs text-muted-foreground">· {c.products} producto{c.products === 1 ? "" : "s"}</span>
            </span>
            {editable ? (
              <span className="flex gap-1">
                <RenameCategory id={c.id} name={c.name} />
                <ConfirmAction
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${c.name}`}>
                      <Trash2 />
                    </Button>
                  }
                  title={`¿Eliminar “${c.name}”?`}
                  description="Sus productos quedan sin categoría; no se borran."
                  confirmLabel="Eliminar"
                  action={() => deleteCategoryAction(c.id)}
                  onDone={() => router.refresh()}
                />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <form
          noValidate
          className="flex gap-2"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) router.refresh();
          }}
        >
          <div className="flex-1">
            <Input name="name" placeholder="Nueva categoría" maxLength={60} aria-label="Nueva categoría" />
            {fieldErrors.name ? <p className="mt-1 text-xs text-destructive">{fieldErrors.name[0]}</p> : null}
          </div>
          <SubmitButton pending={pending} variant="outline">
            <Plus /> Agregar
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

function RenameCategory({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(saveCategoryAction.bind(null, id));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Renombrar ${name}`}>
          <Pencil />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Renombrar categoría</DialogTitle>
          <DialogDescription>Se actualiza en todos sus productos.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-3"
          action={async (fd) => {
            const r = await run(fd);
            if (r.ok) {
              setOpen(false);
              router.refresh();
            }
          }}
        >
          <FormField label="Nombre" htmlFor={`cat-${id}`} error={fieldErrors.name}>
            <Input id={`cat-${id}`} name="name" defaultValue={name} maxLength={60} />
          </FormField>
          <SubmitButton pending={pending}>Guardar</SubmitButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface SupplierRow {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  archived_at: string | null;
}

export function SupplierManager({ suppliers, editable }: { suppliers: SupplierRow[]; editable: boolean }) {
  const router = useRouter();
  return (
    <div className="grid gap-3">
      {suppliers.length === 0 ? <p className="text-sm text-muted-foreground">Sin proveedores cargados.</p> : null}
      <ul className="divide-y divide-border text-sm">
        {suppliers.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-2 py-2">
            <span className={s.archived_at ? "text-muted-foreground" : ""}>
              <span className="font-medium">{s.name}</span>
              {s.archived_at ? " (archivado)" : ""}
              <span className="block text-xs text-muted-foreground">{[s.contact_name, s.phone, s.email].filter(Boolean).join(" · ") || "Sin datos de contacto"}</span>
            </span>
            {editable ? (
              <span className="flex gap-1">
                <SupplierDialog
                  supplier={s}
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={`Editar ${s.name}`}>
                      <Pencil />
                    </Button>
                  }
                />
                <ConfirmAction
                  trigger={
                    <Button variant="ghost" size="icon-sm" aria-label={s.archived_at ? `Restaurar ${s.name}` : `Archivar ${s.name}`}>
                      {s.archived_at ? <ArchiveRestore /> : <Archive />}
                    </Button>
                  }
                  title={s.archived_at ? "¿Restaurar proveedor?" : "¿Archivar proveedor?"}
                  description={s.archived_at ? "Vuelve a aparecer al cargar productos." : "Deja de aparecer al cargar productos. Su historial se conserva."}
                  confirmLabel={s.archived_at ? "Restaurar" : "Archivar"}
                  destructive={!s.archived_at}
                  action={() => setSupplierArchivedAction(s.id, !s.archived_at)}
                  onDone={() => router.refresh()}
                />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <SupplierDialog
          trigger={
            <Button variant="outline" size="sm" className="w-fit">
              <Plus /> Nuevo proveedor
            </Button>
          }
        />
      ) : null}
    </div>
  );
}

function SupplierDialog({ supplier, trigger }: { supplier?: SupplierRow; trigger: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(saveSupplierAction.bind(null, supplier?.id ?? null));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{supplier ? "Editar proveedor" : "Nuevo proveedor"}</DialogTitle>
          <DialogDescription>Datos de contacto para reponer repuestos.</DialogDescription>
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
          <FormField label="Nombre" htmlFor="sup-name" error={fieldErrors.name} className="sm:col-span-2">
            <Input id="sup-name" name="name" defaultValue={supplier?.name} maxLength={120} />
          </FormField>
          <FormField label="Contacto" htmlFor="sup-contact" error={fieldErrors.contact_name}>
            <Input id="sup-contact" name="contact_name" defaultValue={supplier?.contact_name ?? ""} maxLength={120} />
          </FormField>
          <FormField label="Teléfono" htmlFor="sup-phone" error={fieldErrors.phone}>
            <Input id="sup-phone" name="phone" type="tel" defaultValue={supplier?.phone ?? ""} maxLength={40} />
          </FormField>
          <FormField label="Correo" htmlFor="sup-email" error={fieldErrors.email} className="sm:col-span-2">
            <Input id="sup-email" name="email" type="email" defaultValue={supplier?.email ?? ""} maxLength={120} />
          </FormField>
          <FormField label="Notas" htmlFor="sup-notes" error={fieldErrors.notes} className="sm:col-span-2">
            <Textarea id="sup-notes" name="notes" rows={2} defaultValue={supplier?.notes ?? ""} maxLength={1000} />
          </FormField>
          <div className="sm:col-span-2">
            <SubmitButton pending={pending}>Guardar</SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
