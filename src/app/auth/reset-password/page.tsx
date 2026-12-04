import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/layout/auth-shell";
import { ResetPasswordForm } from "@/modules/auth/auth-forms";
import { getUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Nueva contraseña" };

export default async function ResetPasswordPage() {
  // The recovery link creates a short-lived session in /auth/callback.
  const session = await getUser();
  if (!session) redirect("/login?error=link");
  return (
    <AuthShell title="Nueva contraseña" subtitle={`Cuenta: ${session.user.email}`}>
      <ResetPasswordForm />
    </AuthShell>
  );
}
