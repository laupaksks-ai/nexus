"use client";

import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteProductAction, toggleProductAction } from "@/modules/products/actions";

export function ToggleProductButton({ id, active }: { id: string; active: boolean }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="outline">
          {active ? <Archive /> : <ArchiveRestore />} {active ? "Dar de baja" : "Reactivar"}
        </Button>
      }
      title={active ? "¿Dar de baja el producto?" : "¿Reactivar el producto?"}
      description={
        active
          ? "Deja de aparecer en el punto de venta. Su historial de ventas y movimientos se conserva y podés reactivarlo cuando quieras."
          : "Vuelve a aparecer en el punto de venta."
      }
      confirmLabel={active ? "Dar de baja" : "Reactivar"}
      destructive={active}
      action={() => toggleProductAction(id, !active)}
      onDone={() => router.refresh()}
    />
  );
}

export function DeleteProductButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" className="text-destructive">
          <Trash2 /> Eliminar
        </Button>
      }
      title="¿Eliminar el producto?"
      description="Solo se pueden eliminar productos sin movimientos de stock. Esta acción no se puede deshacer."
      confirmLabel="Eliminar"
      action={() => deleteProductAction(id)}
      onDone={() => {
        router.push("/products");
        router.refresh();
      }}
    />
  );
}
