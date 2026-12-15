"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { useServerAction } from "@/hooks/use-server-action";
import { deleteTenantAction, leaveTenantAction } from "@/modules/tenants/actions";

function goHome(router: ReturnType<typeof useRouter>) {
  router.replace("/dashboard");
  router.refresh();
}

export function LeaveTenantButton({ tenantName }: { tenantName: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={<Button variant="outline">Salir del negocio</Button>}
      title={`¿Salir de ${tenantName}?`}
      description="Perderás el acceso a todos sus datos. Para volver necesitarás una nueva invitación."
      confirmLabel="Salir"
      action={leaveTenantAction}
      onDone={() => goHome(router)}
    />
  );
}

export function DeleteTenantButton({ tenantName }: { tenantName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const { run, pending } = useServerAction(deleteTenantAction, {
    onSuccess: () => {
      setOpen(false);
      goHome(router);
    },
  });
  return (
    <AlertDialog open={open} onOpenChange={(o) => (setOpen(o), setConfirm(""))}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">Eliminar negocio</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Eliminar “{tenantName}”</AlertDialogTitle>
          <AlertDialogDescription>
            Se eliminarán de forma permanente clientes, reparaciones, inventario, pagos, garantías y empleados. Esta acción no se puede deshacer. Exportá tus datos antes.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="confirm-name">Escribí el nombre del negocio para confirmar</Label>
          <Input id="confirm-name" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
          <Button variant="destructive" disabled={pending || confirm.trim() !== tenantName} onClick={() => void run(confirm)}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Eliminar definitivamente
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
