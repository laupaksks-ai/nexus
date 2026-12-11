import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { Scanner } from "@/modules/scan/scanner";
import { aiConfigured } from "@/server/intelligence";

export const metadata: Metadata = { title: "Escanear" };

const ERRORS: Record<string, string> = {
  invalid: "El código QR no es válido.",
  denied: "Ese código no corresponde a un animal de tus organizaciones, o fue reemplazado por uno nuevo.",
};

export default async function ScanPage({ searchParams }: PageProps<"/scan">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const then = sp.then === "inspection" || sp.then === "incident" ? sp.then : null;
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  return (
    <>
      <PageHeader
        eyebrow="Campo"
        title="Escanear QR o caravana"
        description={then === "inspection" ? "Identificá al animal para iniciar la inspección." : then === "incident" ? "Identificá al animal para registrar el caso." : "Identificá un animal para abrir su ficha."}
      />
      {error ? (
        <p role="alert" className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">
          {error}
        </p>
      ) : null}
      <Scanner then={then} aiAvailable={aiConfigured() && can(ctx.role, "ai:use")} />
    </>
  );
}
