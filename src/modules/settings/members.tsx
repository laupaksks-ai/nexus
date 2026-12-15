"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, Loader2, MailPlus, Trash2, UserCheck, UserMinus, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { assignableRoles } from "@/lib/validation/schemas";
import { changeRoleAction, inviteMemberAction, removeMemberAction, revokeInvitationAction, setMemberStatusAction } from "@/modules/tenants/actions";

export function InviteMemberDialog({ disabledReason }: { disabledReason?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviteRole, setInviteRole] = useState<(typeof assignableRoles)[number]>("technician");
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
          <MailPlus /> Invitar empleado
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{link ? "Invitación creada" : "Invitar a un empleado"}</DialogTitle>
          <DialogDescription>
            {link
              ? "Enviale este enlace a la persona invitada (por WhatsApp o correo). Debe iniciar sesión o registrarse con el mismo correo. Vence en 7 días y no se vuelve a mostrar."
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
            <FormField label="Rol" htmlFor="invite-role" error={fieldErrors.role} hint={ROLE_DESCRIPTIONS[inviteRole]}>
              <NativeSelect id="invite-role" name="role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as (typeof assignableRoles)[number])}>
                {assignableRoles.map((r) => (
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

export function RoleSelect({ userId, role, name, canAssignOwner }: { userId: string; role: Role; name: string; canAssignOwner: boolean }) {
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
        {(canAssignOwner ? (["owner", ...assignableRoles] as Role[]) : (assignableRoles as readonly Role[])).map((r) => (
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
      description="Perderá el acceso al negocio de inmediato. Todo lo que registró se conserva."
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

export function MemberStatusButton({ userId, name, status }: { userId: string; name: string; status: "active" | "disabled" }) {
  const router = useRouter();
  const disabling = status === "active";
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon" aria-label={disabling ? `Desactivar a ${name}` : `Reactivar a ${name}`}>
          {disabling ? <UserX /> : <UserCheck />}
        </Button>
      }
      title={disabling ? `¿Desactivar el acceso de ${name}?` : `¿Reactivar el acceso de ${name}?`}
      description={disabling ? "No podrá ingresar al negocio hasta que lo reactives. Conserva su rol e historial." : "Vuelve a tener acceso con su rol actual."}
      confirmLabel={disabling ? "Desactivar" : "Reactivar"}
      destructive={disabling}
      action={() => setMemberStatusAction(userId, disabling ? "disabled" : "active")}
      onDone={() => router.refresh()}
    />
  );
}
