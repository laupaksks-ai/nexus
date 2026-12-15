"use client";

import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteCustomerAction, setCustomerArchivedAction } from "./actions";

export function CustomerArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="outline">
          {archived ? <ArchiveRestore /> : <Archive />} {archived ? "Restaurar" : "Archivar"}
        </Button>
      }
      title={archived ? "¿Restaurar cliente?" : "¿Archivar cliente?"}
      description={
        archived ? "Vuelve a aparecer en búsquedas y listados." : "Deja de aparecer en búsquedas y listados. Su historial de órdenes y pagos se conserva."
      }
      confirmLabel={archived ? "Restaurar" : "Archivar"}
      destructive={!archived}
      action={() => setCustomerArchivedAction(id, !archived)}
      onDone={() => router.refresh()}
    />
  );
}

export function CustomerDeleteButton({ id }: { id: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" className="text-destructive hover:text-destructive">
          <Trash2 /> Eliminar
        </Button>
      }
      title="¿Eliminar cliente?"
      description="Solo se puede eliminar un cliente sin órdenes. Si tiene historial, archivalo. Queda registrado en la auditoría."
      confirmLabel="Eliminar"
      action={() => deleteCustomerAction(id)}
      onDone={() => router.push("/customers")}
    />
  );
}
