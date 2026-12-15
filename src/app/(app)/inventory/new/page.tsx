import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { requireTenant } from "@/lib/auth/session";
import { ProductForm } from "@/modules/inventory/product-form";

export const metadata: Metadata = { title: "Nuevo producto" };

export default async function NewProductPage() {
  const ctx = await requireTenant("inventory:write");
  if (ctx.access !== "full") redirect("/inventory");
  const [{ data: categories }, { data: suppliers }] = await Promise.all([
    ctx.supabase.from("categories").select("id, name").eq("tenant_id", ctx.tenant.id).order("sort_order").order("name"),
    ctx.supabase.from("suppliers").select("id, name").eq("tenant_id", ctx.tenant.id).is("archived_at", null).order("name"),
  ]);
  return (
    <>
      <PageHeader eyebrow="Inventario" title="Nuevo producto" description="El stock inicial queda registrado como primer movimiento, con su costo." />
      <Card>
        <CardContent>
          <ProductForm categories={categories ?? []} suppliers={suppliers ?? []} />
        </CardContent>
      </Card>
    </>
  );
}
