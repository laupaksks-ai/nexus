import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/layout/auth-shell";
import { SignUpForm } from "@/modules/auth/auth-forms";
import { safeNext } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function SignUpPage({ searchParams }: PageProps<"/signup">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? safeNext(sp.next, "/onboarding") : undefined;
  return (
    <AuthShell
      title="Creá tu cuenta"
      subtitle="Probá BARBER OS gratis. Sin tarjeta."
      footer={
        <>
          ¿Ya tenés cuenta?{" "}
          <Link href={next ? `/login?next=${encodeURIComponent(next)}` : "/login"} className="font-medium text-foreground hover:underline">
            Ingresá
          </Link>
        </>
      }
    >
      <SignUpForm next={next} />
    </AuthShell>
  );
}
