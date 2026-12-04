import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/auth-shell";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { formatDate } from "@/lib/format";
import { AcceptInvite } from "@/modules/organizations/accept-invite";

export const metadata: Metadata = { title: "Invitación" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const session = await getUser();
  if (!session) redirect(`/login?next=/invite/${token}`);
  if (!/^[0-9a-f-]{36}$/i.test(token)) redirect("/dashboard");

  const { data } = await session.supabase.rpc("get_invitation", { p_token: token });
  const invite = (data as { org_name: string; role: Role; email: string; expires_at: string; accepted: boolean }[] | null)?.[0];

  if (!invite) {
    return (
      <AuthShell title="Invitación no disponible" subtitle={`Iniciaste sesión como ${session.user.email}.`}>
        <p className="text-sm text-muted-foreground">
          La invitación no existe, venció o fue enviada a otro correo. Pedile a un administrador que te invite nuevamente.
        </p>
        <Button asChild variant="outline" className="mt-6 w-full">
          <Link href="/dashboard">Ir al inicio</Link>
        </Button>
      </AuthShell>
    );
  }

  const expired = new Date(invite.expires_at) < new Date();
  return (
    <AuthShell title={`Unite a ${invite.org_name}`} subtitle={`Rol: ${ROLE_LABELS[invite.role]} · Vence el ${formatDate(invite.expires_at)}`}>
      {invite.accepted ? (
        <p className="text-sm text-muted-foreground">Esta invitación ya fue aceptada.</p>
      ) : expired ? (
        <p className="text-sm text-destructive">Esta invitación venció.</p>
      ) : (
        <AcceptInvite token={token} />
      )}
    </AuthShell>
  );
}
