import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ClipboardList, Mail, Pencil, Phone, Plus, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { formatMoney } from "@/lib/format";
import { homePath, requireOrg } from "@/lib/auth/session";
import { SupplierDialog } from "@/modules/catalog/supplier-dialog";
import { ToggleSupplierButton } from "@/modules/catalog/supplier-toggle";
import type { Supplier } from "@/types/domain";

export const metadata: Metadata = { title: "Proveedores" };

export default async function SuppliersPage() {
  const ctx = await requireOrg();
  if (!can(ctx, "suppliers:manage") && !can(ctx, "purchases:manage")) redirect(`${homePath(ctx)}?denied=1`);
  const manage = can(ctx, "suppliers:manage");
  const purchases = can(ctx, "purchases:manage") || can(ctx, "finance:view");

  const [{ data }, { data: prodRows }, { data: debtRows }] = await Promise.all([
    ctx.supabase.from("suppliers").select("id, name, contact_name, phone, email, address, tax_id, notes, active").eq("org_id", ctx.org.id).order("active", { ascending: false }).order("name"),
    ctx.supabase.from("products").select("supplier_id").eq("org_id", ctx.org.id).eq("active", true).not("supplier_id", "is", null).limit(20000),
    purchases ? ctx.supabase.from("purchases").select("supplier_id, balance").eq("org_id", ctx.org.id).gt("balance", 0).limit(20000) : Promise.resolve({ data: [] }),
  ]);
  const suppliers = (data ?? []) as Supplier[];
  const counts = new Map<string, number>();
  for (const r of (prodRows ?? []) as { supplier_id: string }[]) counts.set(r.supplier_id, (counts.get(r.supplier_id) ?? 0) + 1);
  const debts = new Map<string, number>();
  for (const r of (debtRows ?? []) as { supplier_id: string; balance: number }[]) debts.set(r.supplier_id, (debts.get(r.supplier_id) ?? 0) + Number(r.balance));

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Proveedores"
        description="Datos de contacto, productos que te provee cada uno y cuánto le debés."
        actions={
          manage ? (
            <SupplierDialog
              trigger={
                <Button>
                  <Plus /> Nuevo proveedor
                </Button>
              }
            />
          ) : null
        }
      />
      {suppliers.length === 0 ? (
        <EmptyState icon={Truck} title="Todavía no cargaste proveedores" description="Agregalos para asociarlos a tus productos y registrar compras." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {suppliers.map((s) => (
            <Card key={s.id} className={s.active ? "" : "opacity-60"}>
              <CardContent className="grid gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{s.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {[s.contact_name, s.tax_id ? `CUIT ${s.tax_id}` : null].filter(Boolean).join(" · ") || "Sin datos de contacto"}
                    </p>
                  </div>
                  {s.active ? <Badge variant="secondary">{counts.get(s.id) ?? 0} productos</Badge> : <Badge variant="outline">Inactivo</Badge>}
                </div>
                <div className="flex flex-wrap gap-2 text-sm">
                  {s.phone ? (
                    <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                      <Phone className="size-3.5" /> {s.phone}
                    </a>
                  ) : null}
                  {s.email ? (
                    <a href={`mailto:${s.email}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                      <Mail className="size-3.5" /> {s.email}
                    </a>
                  ) : null}
                </div>
                {s.notes ? <p className="line-clamp-2 text-xs text-muted-foreground">{s.notes}</p> : null}
                {purchases ? (
                  <p className="text-sm">
                    {debts.get(s.id) ? (
                      <span className="font-medium text-warning">Le debés {formatMoney(debts.get(s.id))}</span>
                    ) : (
                      <span className="text-muted-foreground">Sin deuda</span>
                    )}
                  </p>
                ) : null}
                {manage || purchases ? (
                  <div className="flex flex-wrap gap-2">
                    {purchases ? (
                      <Button asChild variant="outline" size="sm">
                        <Link href={`/purchases?supplier=${s.id}${debts.get(s.id) ? "&pay=pending" : ""}`}>
                          <ClipboardList /> Compras
                        </Link>
                      </Button>
                    ) : null}
                    {manage ? (
                      <>
                        <SupplierDialog
                          supplier={s}
                          trigger={
                            <Button variant="outline" size="sm">
                              <Pencil /> Editar
                            </Button>
                          }
                        />
                        <ToggleSupplierButton id={s.id} active={s.active} />
                      </>
                    ) : null}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {can(ctx, "products:view") ? (
        <p className="text-xs text-muted-foreground">
          Para asignar el proveedor habitual de un producto, editalo desde{" "}
          <Link href="/products" className="text-primary underline underline-offset-2">
            Productos
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
