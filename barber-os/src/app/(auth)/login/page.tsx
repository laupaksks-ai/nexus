import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/layout/auth-shell";
import { SignInForm } from "@/modules/auth/auth-forms";
import { safeNext } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? safeNext(sp.next) : undefined;
  const linkError = sp.error === "link";
  return (
    <AuthShell
      title="Ingresá a tu barbería"
      subtitle="Usá el correo con el que te registraste."
      footer={
        <>
          ¿No tenés cuenta?{" "}
          <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"} className="font-medium text-foreground hover:underline">
            Creá tu barbería gratis
          </Link>
        </>
      }
    >
      {linkError ? (
        <p role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          El enlace no es válido o venció. Pedí uno nuevo.
        </p>
      ) : null}
      <SignInForm next={next} />
    </AuthShell>
  );
}
