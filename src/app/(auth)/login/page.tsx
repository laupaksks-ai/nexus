import Link from "next/link";
import type { Metadata } from "next";
import { AuthShell } from "@/components/layout/auth-shell";
import { SignInForm } from "@/modules/auth/auth-forms";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  const linkError = sp.error === "link";
  return (
    <AuthShell
      title="Bienvenido de nuevo"
      subtitle="Ingresá a tu centro de inteligencia."
      footer={
        <>
          ¿No tenés cuenta?{" "}
          <Link href="/signup" className="font-medium text-primary hover:underline">
            Crear cuenta
          </Link>
        </>
      }
    >
      {linkError ? (
        <p className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          El enlace no es válido o expiró. Solicitá uno nuevo.
        </p>
      ) : null}
      <SignInForm next={next} />
    </AuthShell>
  );
}
