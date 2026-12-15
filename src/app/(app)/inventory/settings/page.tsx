import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { requireTenant } from "@/lib/auth/session";
import { CategoryManager, SupplierManager } from "@/modules/inventory/catalog-managers";

export const metadata: Metadata = { title: "Categorías y proveedores" };

export default async function InventorySettingsPage() {
  const ctx = await requireTenant("inventory:write");
  const [{ data: categories }, { data: suppliers }, { data: products }] = await Promise.all([
    ctx.supabase.from("categories").select("id, name").eq("tenant_id", ctx.tenant.id).order("sort_order").order("name"),
    ctx.supabase.from("suppliers").select("id, name, contact_name, phone, email, notes, archived_at").eq("tenant_id", ctx.tenant.id).order("name"),
    ctx.supabase.from("products").select("category_id").eq("tenant_id", ctx.tenant.id).not("category_id", "is", null),
  ]);
  const counts = new Map<string, number>();
  for (const p of products ?? []) counts.set(p.category_id!, (counts.get(p.category_id!) ?? 0) + 1);
  const editable = ctx.access === "full";
  return (
    <>
      <PageHeader eyebrow="Inventario" title="Categorías y proveedores" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Categorías</CardTitle>
            <CardDescription>Ordenan el inventario y los reportes.</CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryManager categories={(categories ?? []).map((c) => ({ ...c, products: counts.get(c.id) ?? 0 }))} editable={editable} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Proveedores</CardTitle>
          </CardHeader>
          <CardContent>
            <SupplierManager suppliers={suppliers ?? []} editable={editable} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
