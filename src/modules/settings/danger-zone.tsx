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
import { deleteOrganizationAction, leaveOrganizationAction } from "@/modules/organizations/actions";

function goHome(router: ReturnType<typeof useRouter>) {
  router.replace("/dashboard");
  router.refresh();
}

export function LeaveOrganizationButton({ orgName }: { orgName: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={<Button variant="outline">Salir del comercio</Button>}
      title={`¿Salir de ${orgName}?`}
      description="Perderás el acceso a todos sus datos. Para volver necesitarás una nueva invitación."
      confirmLabel="Salir"
      action={leaveOrganizationAction}
      onDone={() => goHome(router)}
    />
  );
}

export function DeleteOrganizationButton({ orgName }: { orgName: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const { run, pending } = useServerAction(deleteOrganizationAction, {
    onSuccess: () => {
      setOpen(false);
      goHome(router);
    },
  });
  return (
    <AlertDialog open={open} onOpenChange={(o) => (setOpen(o), setConfirm(""))}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">Eliminar comercio</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Eliminar “{orgName}”</AlertDialogTitle>
          <AlertDialogDescription>
            Se eliminarán de forma permanente productos, proveedores, ventas, movimientos, conversaciones de IA y miembros. Esta acción no se puede deshacer.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="confirm-name">Escribí el nombre del comercio para confirmar</Label>
          <Input id="confirm-name" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancelar</AlertDialogCancel>
          <Button variant="destructive" disabled={pending || confirm.trim() !== orgName} onClick={() => void run(confirm)}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Eliminar definitivamente
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
