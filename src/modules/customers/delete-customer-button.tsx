"use client";

import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteCustomerAction } from "@/modules/customers/actions";

export function DeleteCustomerButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      title={`¿Eliminar a ${name}?`}
      description="Se eliminarán sus notas. Las ventas se conservan sin cliente asociado. Si solo querés ocultarlo, archivalo desde Editar."
      confirmLabel="Eliminar cliente"
      action={() => deleteCustomerAction(id)}
      onDone={() => router.replace("/customers")}
      trigger={
        <Button variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 /> Eliminar
        </Button>
      }
    />
  );
}
