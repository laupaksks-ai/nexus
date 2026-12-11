import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { FieldConsole } from "@/modules/field/field-console";

export const metadata: Metadata = { title: "Modo campo" };

/**
 * Esta pantalla la guarda el service worker para usarla sin conexión: no
 * depende de la consulta de la URL (el animal elegido se lee en el cliente).
 */
export default async function FieldPage() {
  const ctx = await requireOrg();
  return (
    <>
      <PageHeader eyebrow="Campo" title="Modo campo sin conexión" description="Prepará el dispositivo, trabajá sin señal y sincronizá al volver." />
      <Suspense>
        <FieldConsole orgId={ctx.org.id} orgName={ctx.org.name} canWrite={can(ctx.role, "records:create")} />
      </Suspense>
    </>
  );
}
