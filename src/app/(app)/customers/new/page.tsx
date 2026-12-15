import type { Metadata } from "next";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { requireTenant } from "@/lib/auth/session";
import { CustomerForm } from "@/modules/customers/customer-form";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Nuevo cliente" };

export default async function NewCustomerPage() {
  const ctx = await requireTenant("customers:write");
  if (ctx.access !== "full") redirect("/customers");
  return (
    <>
      <PageHeader eyebrow="Clientes" title="Nuevo cliente" description="Si ya existe alguien con el mismo teléfono, correo o un nombre parecido, te lo avisamos antes de guardar." />
      <Card>
        <CardContent>
          <CustomerForm />
        </CardContent>
      </Card>
    </>
  );
}
