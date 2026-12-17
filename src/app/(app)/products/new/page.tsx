import type { Metadata } from "next";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { ProductForm } from "@/modules/products/product-form";

export const metadata: Metadata = { title: "Nuevo producto" };

export default async function NewProductPage() {
  const ctx = await requireOrg("products:manage");
  const [{ data: categories }, { data: suppliers }] = await Promise.all([
    ctx.supabase.from("categories").select("id, name").eq("org_id", ctx.org.id).order("name"),
    ctx.supabase.from("suppliers").select("id, name").eq("org_id", ctx.org.id).eq("active", true).order("name"),
  ]);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4">
      <PageHeader eyebrow="Productos" title="Nuevo producto" description="Los campos obligatorios son el nombre y el precio de venta." />
      <Card>
        <CardContent>
          <ProductForm categories={categories ?? []} suppliers={suppliers ?? []} viewCost={can(ctx, "products:view_cost")} canStock={can(ctx, "inventory:adjust")} />
        </CardContent>
      </Card>
    </div>
  );
}
