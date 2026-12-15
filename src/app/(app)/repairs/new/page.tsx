import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";
import { NewRepairForm } from "@/modules/repairs/new-repair-form";
import { getTeam } from "@/modules/tenants/queries";

export const metadata: Metadata = { title: "Nueva orden" };

export default async function NewRepairPage({ searchParams }: PageProps<"/repairs/new">) {
  const ctx = await requireTenant("repairs:write");
  if (ctx.access !== "full") redirect("/repairs");
  const sp = await searchParams;
  const customerId = typeof sp.customer === "string" && uuid.safeParse(sp.customer).success ? sp.customer : null;

  const [team, { data: policies }, customerRes, { data: tenantRow }] = await Promise.all([
    getTeam(ctx),
    ctx.supabase.from("warranty_policies").select("id, name, days, is_default").eq("tenant_id", ctx.tenant.id).eq("is_active", true).order("days"),
    customerId
      ? ctx.supabase.from("customers").select("id, full_name, phone").eq("id", customerId).eq("tenant_id", ctx.tenant.id).is("archived_at", null).maybeSingle()
      : Promise.resolve({ data: null }),
    ctx.supabase.from("tenants").select("receipt_terms").eq("id", ctx.tenant.id).single(),
  ]);
  const technicians = team.filter((m) => ["owner", "admin", "technician"].includes(m.role)).map((m) => ({ id: m.id, name: m.name }));

  return (
    <>
      <PageHeader eyebrow="Reparaciones" title="Recibir equipo" description="Se genera el número de orden y queda registrado en el historial." />
      <NewRepairForm
        initialCustomer={customerRes.data}
        technicians={technicians}
        policies={policies ?? []}
        canCreateCustomer={can(ctx.role, "customers:write")}
        receiptTerms={tenantRow?.receipt_terms ?? null}
        defaultTechnician={ctx.role === "technician" ? ctx.user.id : null}
      />
    </>
  );
}
