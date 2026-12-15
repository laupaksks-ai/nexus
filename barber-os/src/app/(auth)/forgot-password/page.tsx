import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/layout/auth-shell";
import { ForgotPasswordForm } from "@/modules/auth/auth-forms";

export const metadata: Metadata = { title: "Recuperar contraseña" };

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Recuperar contraseña"
      subtitle="Te enviamos un enlace para crear una nueva."
      footer={
        <Link href="/login" className="font-medium text-foreground hover:underline">
          Volver a ingresar
        </Link>
      }
    >
      <ForgotPasswordForm />
    </AuthShell>
  );
}
