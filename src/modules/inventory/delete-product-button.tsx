"use client";

import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteProductAction } from "@/modules/inventory/actions";

export function DeleteProductButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      title={`¿Eliminar "${name}"?`}
      description="Se eliminará su historial de movimientos. Las ventas pasadas conservan la descripción. Si solo querés dejar de venderlo, marcalo como inactivo."
      confirmLabel="Eliminar producto"
      action={() => deleteProductAction(id)}
      onDone={() => router.replace("/inventory")}
      trigger={
        <Button variant="outline" className="text-destructive hover:text-destructive" aria-label="Eliminar producto">
          <Trash2 />
        </Button>
      }
    />
  );
}
