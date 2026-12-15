import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireTenant } from "@/lib/auth/session";
import { ProfileForm } from "@/modules/auth/profile-form";

export const metadata: Metadata = { title: "Mi perfil" };

export default async function ProfilePage() {
  const ctx = await requireTenant();
  return (
    <div className="grid max-w-2xl gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Mi perfil</CardTitle>
          <CardDescription>Tus datos personales son visibles solo para tus compañeros de barbería.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm fullName={ctx.profile?.full_name ?? ""} phone={ctx.profile?.phone ?? null} email={ctx.user.email} />
        </CardContent>
      </Card>
      <p className="text-xs text-muted-foreground">
        ¿Querés cambiar la contraseña?{" "}
        <Link href="/forgot-password" className="text-foreground underline underline-offset-2">
          Te enviamos un enlace
        </Link>
        .
      </p>
    </div>
  );
}
