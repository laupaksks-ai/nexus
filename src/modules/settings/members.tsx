"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, Loader2, MailPlus, Trash2, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { changeRoleAction, inviteMemberAction, removeMemberAction, revokeInvitationAction } from "@/modules/organizations/actions";

export function InviteMemberDialog({ disabledReason }: { disabledReason?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(inviteMemberAction, {
    onSuccess: (d) => {
      setLink(d.inviteUrl.startsWith("http") ? d.inviteUrl : `${window.location.origin}${d.inviteUrl}`);
      router.refresh();
    },
  });

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success("Enlace copiado.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("No se pudo copiar. Seleccioná el enlace y copialo manualmente.");
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setLink(null);
          setFieldErrors({});
        }
      }}
    >
      <DialogTrigger asChild>
        <Button disabled={Boolean(disabledReason)} title={disabledReason}>
          <MailPlus /> Invitar miembro
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{link ? "Invitación creada" : "Invitar a un miembro"}</DialogTitle>
          <DialogDescription>
            {link
              ? "Enviale este enlace a la persona invitada. Debe iniciar sesión (o registrarse) con el mismo correo. Vence en 7 días."
              : "Se genera un enlace personal de invitación. La persona debe usar el mismo correo para aceptarla."}
          </DialogDescription>
        </DialogHeader>
        {link ? (
          <>
            <div className="flex gap-2">
              <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Enlace de invitación" className="font-mono text-xs" />
              <Button type="button" variant="outline" onClick={copy} aria-label="Copiar enlace">
                {copied ? <Check /> : <Copy />}
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={() => setOpen(false)}>Listo</Button>
            </DialogFooter>
          </>
        ) : (
          <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
            <FormField label="Correo electrónico" htmlFor="invite-email" error={fieldErrors.email}>
              <Input id="invite-email" name="email" type="email" required autoComplete="off" placeholder="persona@empresa.com" />
            </FormField>
            <FormField label="Rol" htmlFor="invite-role" error={fieldErrors.role} hint="Encargado: atiende el kiosco (ventas, inventario, caja y compras). Administrador: control total, usuarios y permisos. Lo que puede hacer el Encargado se ajusta en Configuración → Permisos.">
              <NativeSelect id="invite-role" name="role" defaultValue="manager">
                {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
            <DialogFooter>
              <SubmitButton pending={pending}>Crear invitación</SubmitButton>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function RoleSelect({ userId, role, name }: { userId: string; role: Role; name: string }) {
  const router = useRouter();
  const [value, setValue] = useState(role);
  const { run, pending } = useServerAction(changeRoleAction, { onSuccess: () => router.refresh() });
  return (
    <div className="flex items-center gap-2">
      {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
      <NativeSelect
        aria-label={`Rol de ${name}`}
        className="w-40"
        value={value}
        disabled={pending}
        onChange={async (e) => {
          const next = e.target.value as Role;
          const prev = value;
          setValue(next);
          const r = await run(userId, next);
          if (!r.ok) setValue(prev);
        }}
      >
        {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
          <option key={r} value={r}>
            {ROLE_LABELS[r]}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

export function RemoveMemberButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon" aria-label={`Quitar a ${name}`}>
          <UserMinus />
        </Button>
      }
      title={`¿Quitar a ${name}?`}
      description="Perderá el acceso a la empresa de inmediato. Sus registros cargados se conservan."
      confirmLabel="Quitar"
      action={() => removeMemberAction(userId)}
      onDone={() => router.refresh()}
    />
  );
}

export function RevokeInvitationButton({ id, email }: { id: string; email: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon" aria-label={`Revocar invitación a ${email}`}>
          <Trash2 />
        </Button>
      }
      title="¿Revocar la invitación?"
      description={`El enlace enviado a ${email} dejará de funcionar.`}
      confirmLabel="Revocar"
      action={() => revokeInvitationAction(id)}
      onDone={() => router.refresh()}
    />
  );
}
