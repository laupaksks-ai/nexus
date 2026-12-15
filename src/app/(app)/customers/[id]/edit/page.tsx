import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { requireTenant } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";
import { CustomerForm } from "@/modules/customers/customer-form";

export const metadata: Metadata = { title: "Editar cliente" };

export default async function EditCustomerPage({ params }: PageProps<"/customers/[id]/edit">) {
  const ctx = await requireTenant("customers:write");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  if (ctx.access !== "full") redirect(`/customers/${id}`);
  const { data: c } = await ctx.supabase
    .from("customers")
    .select("id, full_name, phone, email, document_id, notes, tags, segment, contact_preference, marketing_consent, marketing_consent_at, referred_by")
    .eq("id", id)
    .eq("tenant_id", ctx.tenant.id)
    .maybeSingle();
  if (!c) notFound();
  const referrer = c.referred_by
    ? (await ctx.supabase.from("customers").select("id, full_name").eq("id", c.referred_by).eq("tenant_id", ctx.tenant.id).maybeSingle()).data
    : null;
  return (
    <>
      <PageHeader eyebrow="Clientes" title={`Editar: ${c.full_name}`} />
      <Card>
        <CardContent>
          <CustomerForm initial={{ ...c, referred_by: referrer }} />
        </CardContent>
      </Card>
    </>
  );
}
