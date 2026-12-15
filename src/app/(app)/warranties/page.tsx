import type { Metadata } from "next";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { requireTenant } from "@/lib/auth/session";
import { isoFromNow } from "@/lib/dates";
import { formatDateIn } from "@/lib/format";
import { cn } from "@/lib/utils";
import { warrantyState } from "@/modules/warranties/state";

export const metadata: Metadata = { title: "Garantías" };

const PAGE_SIZE = 30;
const VIEWS = [
  { key: "active", label: "Vigentes" },
  { key: "expiring", label: "Vencen en 7 días" },
  { key: "claimed", label: "Con reclamo" },
  { key: "expired", label: "Vencidas" },
  { key: "voided", label: "Anuladas" },
] as const;
type View = (typeof VIEWS)[number]["key"];

export default async function WarrantiesPage({ searchParams }: PageProps<"/warranties">) {
  const ctx = await requireTenant("warranties:read");
  const sp = await searchParams;
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : "active";
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const now = isoFromNow();

  let query = ctx.supabase
    .from("warranties")
    .select("id, status, starts_at, ends_at, service_type, repair_orders!inner(id, order_number, customers(full_name), devices(brand, model))", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id)
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (view === "active") query = query.neq("status", "voided").gte("ends_at", now).order("ends_at");
  if (view === "expiring") query = query.neq("status", "voided").gte("ends_at", now).lte("ends_at", isoFromNow(7)).order("ends_at");
  if (view === "claimed") query = query.eq("status", "claimed").order("ends_at", { ascending: false });
  if (view === "expired") query = query.neq("status", "voided").lt("ends_at", now).order("ends_at", { ascending: false });
  if (view === "voided") query = query.eq("status", "voided").order("updated_at", { ascending: false });
  const { data, count, error } = await query;
  if (error) throw error;
  const rows = data ?? [];

  return (
    <>
      <PageHeader eyebrow="Postventa" title="Garantías" description="Se crean automáticamente al entregar una reparación con política de garantía." />
      <nav aria-label="Vista" className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={v.key === "active" ? "/warranties" : `/warranties?view=${v.key}`}
            aria-current={view === v.key ? "page" : undefined}
            className={cn(
              "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors",
              view === v.key ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
            )}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={ShieldCheck} title="No hay garantías en esta vista" description="Las garantías aparecen al entregar órdenes con una política de garantía." />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Orden</TableHead>
                <TableHead className="hidden sm:table-cell">Equipo</TableHead>
                <TableHead>Vence</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((w) => {
                const st = warrantyState(w);
                return (
                  <TableRow key={w.id} className="relative">
                    <TableCell>
                      <Link href={`/warranties/${w.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                        {w.repair_orders.order_number}
                      </Link>
                      <div className="text-xs text-muted-foreground">{w.repair_orders.customers?.full_name}</div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {w.repair_orders.devices?.brand} {w.repair_orders.devices?.model}
                      {w.service_type ? <div className="text-xs text-muted-foreground">{w.service_type}</div> : null}
                    </TableCell>
                    <TableCell className="tabular">{formatDateIn(w.ends_at, ctx.tenant.timezone)}</TableCell>
                    <TableCell>
                      <Badge variant={st.tone}>{st.label}</Badge>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/warranties" params={{ view: view === "active" ? undefined : view }} />
          </div>
        </Card>
      )}
    </>
  );
}
