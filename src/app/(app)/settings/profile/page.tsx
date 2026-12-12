import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { signOutAction } from "@/modules/auth/actions";
import { Button } from "@/components/ui/button";
import { ChangePasswordForm, ProfileForm } from "@/modules/settings/profile-forms";

export const metadata: Metadata = { title: "Mi perfil" };

export default async function ProfilePage() {
  const ctx = await requireOrg();
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Perfil</CardTitle>
            <CardDescription>Así te ven los demás miembros del equipo.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <ProfileForm fullName={ctx.profile?.full_name ?? ""} email={ctx.user.email} professionalId={ctx.profile?.professional_id} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Seguridad</CardTitle>
            <CardDescription>Por seguridad te pedimos tu contraseña actual.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardHeader>
          <div>
            <CardTitle>Tus organizaciones</CardTitle>
            <CardDescription>Organizaciones a las que tenés acceso y tu rol en cada una.</CardDescription>
          </div>
          <form action={signOutAction}>
            <Button variant="outline" size="sm" type="submit">
              Cerrar sesión
            </Button>
          </form>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border">
            {ctx.memberships.map((m) => (
              <li key={m.org.id} className="flex items-center justify-between py-2.5 text-sm">
                <span>
                  {m.org.name}
                  {m.org.id === ctx.org.id ? <span className="ml-2 text-xs text-primary">(activa)</span> : null}
                  {m.org.is_demo ? <span className="ml-2 text-xs text-warning">demo</span> : null}
                </span>
                <span className="text-muted-foreground">{ROLE_LABELS[m.role]}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
