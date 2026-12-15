"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, Link2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { useServerAction } from "@/hooks/use-server-action";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { inviteMemberAction, removeMemberAction, revokeInvitationAction, setMemberRoleAction } from "@/modules/team/actions";

export function InviteForm({ roles }: { roles: Role[] }) {
  const router = useRouter();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [role, setRole] = useState<Role>(roles.includes("barber") ? "barber" : roles[0]!);
  const { run, pending, fieldErrors } = useServerAction(inviteMemberAction, {
    onSuccess: (d) => {
      setLink(d.link);
      setCopied(false);
      router.refresh();
    },
  });
  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      toast.success("Enlace copiado.");
    } catch {
      toast.error("No se pudo copiar. Seleccioná el enlace y copialo a mano.");
    }
  }
  return (
    <div className="grid gap-4">
      <form
        action={(fd) => void run(fd)}
        className="grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-start"
        noValidate
        onSubmit={() => setLink(null)}
      >
        <FormField label="Correo" htmlFor="invite-email" error={fieldErrors.email}>
          <Input id="invite-email" name="email" type="email" required placeholder="barbero@correo.com" autoComplete="off" />
        </FormField>
        <FormField label="Rol" htmlFor="invite-role" error={fieldErrors.role}>
          <NativeSelect id="invite-role" name="role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
        <SubmitButton pending={pending} className="sm:mt-6">
          Invitar
        </SubmitButton>
      </form>
      <p className="-mt-1 text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</p>
      {link ? (
        <div className="rounded-xl border border-silver/25 bg-secondary/60 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <Link2 className="size-4 text-silver" /> Enlace de invitación
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Compartilo con esa persona (por WhatsApp o correo). Vence en 7 días y solo funciona con el correo invitado. El envío automático por correo se habilitará cuando se
            configure el proveedor de e-mail.
          </p>
          <div className="mt-3 flex gap-2">
            <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
            <Button type="button" variant="outline" onClick={() => void copy()} aria-label="Copiar enlace">
              {copied ? <Check /> : <Copy />}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function MemberRoleSelect({ membershipId, role, roles }: { membershipId: string; role: Role; roles: Role[] }) {
  const router = useRouter();
  const { run, pending } = useServerAction(setMemberRoleAction, { onSuccess: () => router.refresh() });
  return (
    <NativeSelect
      aria-label="Rol"
      value={role}
      disabled={pending}
      onChange={(e) => void run(membershipId, e.target.value)}
      className="h-8 w-36 text-xs"
    >
      {roles.includes(role) ? null : <option value={role}>{ROLE_LABELS[role]}</option>}
      {roles.map((r) => (
        <option key={r} value={r}>
          {ROLE_LABELS[r]}
        </option>
      ))}
    </NativeSelect>
  );
}

export function RemoveMemberButton({ membershipId, name }: { membershipId: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="icon-sm" aria-label={`Quitar a ${name}`}>
          <Trash2 />
        </Button>
      }
      title={`¿Quitar a ${name} del equipo?`}
      description="Pierde el acceso a la barbería de inmediato. Su historial (turnos, cobros, auditoría) se conserva."
      confirmLabel="Quitar"
      action={() => removeMemberAction(membershipId)}
      onDone={() => router.refresh()}
    />
  );
}

export function RevokeInvitationButton({ invitationId, email }: { invitationId: string; email: string }) {
  const router = useRouter();
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm">
          Revocar
        </Button>
      }
      title="¿Revocar la invitación?"
      description={`El enlace enviado a ${email} deja de funcionar.`}
      confirmLabel="Revocar"
      action={() => revokeInvitationAction(invitationId)}
      onDone={() => router.refresh()}
    />
  );
}
