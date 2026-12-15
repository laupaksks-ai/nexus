"use client";

import { useRouter } from "next/navigation";
import { Ban, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ReasonDialog } from "@/components/shared/reason-dialog";
import { cancelRepairOrderAction, deleteRepairOrderAction } from "./actions";

export function CancelOrderButton({ orderId, hasStockParts }: { orderId: string; hasStockParts: boolean }) {
  const router = useRouter();
  return (
    <ReasonDialog
      trigger={
        <Button variant="outline">
          <Ban /> Cancelar orden
        </Button>
      }
      title="Cancelar orden"
      description="La orden queda cerrada como cancelada (no se borra). Si hay pagos, anulalos o dejalos como seña según corresponda."
      confirmLabel="Cancelar orden"
      action={cancelRepairOrderAction.bind(null, orderId)}
      onDone={() => router.refresh()}
    >
      {hasStockParts ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="restock" defaultChecked className="mt-0.5 size-4 accent-[var(--primary)]" />
          <span>Devolver al stock los repuestos de inventario usados (desmarcá si quedaron instalados o dañados).</span>
        </label>
      ) : null}
    </ReasonDialog>
  );
}

export function DeleteOrderButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  return (
    <ReasonDialog
      trigger={
        <Button variant="ghost" className="text-destructive hover:text-destructive">
          <Trash2 /> Eliminar
        </Button>
      }
      title="Eliminar orden"
      description="Solo para órdenes cargadas por error, sin pagos ni repuestos de inventario. Se guarda una copia completa en la auditoría con el motivo."
      confirmLabel="Eliminar definitivamente"
      action={deleteRepairOrderAction.bind(null, orderId)}
      onDone={() => router.push("/repairs")}
    />
  );
}
