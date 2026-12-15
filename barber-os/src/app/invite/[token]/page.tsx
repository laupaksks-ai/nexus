import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/layout/auth-shell";
import { Button } from "@/components/ui/button";
import { getUser } from "@/lib/auth/session";
import { ROLE_LABELS, isRole } from "@/lib/auth/permissions";
import { AcceptInvitation } from "@/modules/team/accept-invitation";

export const metadata: Metadata = { title: "Invitación" };

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const session = await getUser();
  const next = `/invite/${token}`;

  if (!session) {
    return (
      <AuthShell title="Te invitaron a un equipo" subtitle="Ingresá o creá tu cuenta con el correo al que llegó la invitación.">
        <div className="grid gap-3">
          <Button asChild>
            <Link href={`/login?next=${encodeURIComponent(next)}`}>Ingresar</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/signup?next=${encodeURIComponent(next)}`}>Crear cuenta</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  const valid = /^[a-f0-9]{48}$/.test(token);
  const { data } = valid ? await session.supabase.rpc("invitation_preview", { p_token: token }).maybeSingle() : { data: null };
  const preview = data as { tenant_name: string; role: string; email: string; expired: boolean; accepted: boolean } | null;

  if (!preview || preview.expired || preview.accepted) {
    return (
      <AuthShell title="Invitación no disponible" subtitle="El enlace no es válido, ya se usó o venció. Pedí una nueva invitación.">
        <Button asChild variant="outline" className="w-full">
          <Link href="/dashboard">Ir al panel</Link>
        </Button>
      </AuthShell>
    );
  }

  const wrongAccount = preview.email.toLowerCase() !== session.user.email.toLowerCase();
  return (
    <AuthShell title={`Unite a ${preview.tenant_name}`} subtitle={`Rol: ${isRole(preview.role) ? ROLE_LABELS[preview.role] : preview.role}`}>
      {wrongAccount ? (
        <p role="alert" className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          La invitación es para {preview.email}, pero ingresaste como {session.user.email}. Cerrá sesión e ingresá con esa cuenta.
        </p>
      ) : (
        <AcceptInvitation token={token} />
      )}
    </AuthShell>
  );
}
