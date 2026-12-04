import Link from "next/link";
import type { Metadata } from "next";
import { Download, Plus, Search, Sparkles, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { customerInsights, SEGMENT_LABELS, type CustomerSegment } from "@/lib/analytics/customers";
import { requireOrg } from "@/lib/auth/session";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CustomerFormDialog } from "@/modules/customers/customer-form-dialog";
import { SegmentBadge } from "@/modules/customers/segment-badge";
import { loadDataset } from "@/server/dataset";

export const metadata: Metadata = { title: "Clientes" };
const PAGE_SIZE = 25;
const SEGMENTS = ["frecuente", "nuevo", "ocasional", "en_riesgo", "inactivo", "sin_compras"] as const;

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().toLowerCase().slice(0, 100) : "";
  const segment = typeof sp.segment === "string" ? sp.segment : "";
  const status = sp.status === "archived" ? "archived" : "active";
  const page = Math.max(1, Number(sp.page) || 1);

  const ds = await loadDataset(ctx);
  const money = (n: number) => formatMoney(n, ctx.org.currency);
  const byId = new Map(ds.customers.map((c) => [c.id, c]));
  const all = customerInsights(ds.customers, ds.sales, ds.today).filter((c) => (byId.get(c.customerId)?.status ?? "active") === status);

  const counts = new Map<string, number>();
  for (const c of all) counts.set(c.segment, (counts.get(c.segment) ?? 0) + 1);
  const repurchaseCount = all.filter((c) => c.repurchase && c.repurchase.score >= 50).length;

  let rows = all;
  if (segment === "recompra") rows = rows.filter((c) => c.repurchase && c.repurchase.score >= 50).sort((a, b) => b.repurchase!.score - a.repurchase!.score);
  else if (SEGMENTS.includes(segment as CustomerSegment)) rows = rows.filter((c) => c.segment === segment);
  if (q) {
    rows = rows.filter((c) => {
      const raw = byId.get(c.customerId);
      return [c.name, raw?.email, raw?.phone].some((v) => v?.toLowerCase().includes(q));
    });
  }
  if (segment !== "recompra") rows = [...rows].sort((a, b) => b.totalSpent - a.totalSpent || a.name.localeCompare(b.name));
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const newButton = (
    <CustomerFormDialog
      autoOpenParam
      trigger={
        <Button>
          <Plus /> Nuevo cliente
        </Button>
      }
    />
  );
  const chip = (key: string, label: string, count: number) => {
    const params = new URLSearchParams();
    if (key) params.set("segment", key);
    if (status === "archived") params.set("status", "archived");
    return (
      <Link
        key={key || "all"}
        href={`/customers?${params.toString()}`}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs transition-colors hover:border-primary/40",
          segment === key && "border-primary/50 bg-primary/12 text-foreground",
        )}
      >
        {key === "recompra" ? <Sparkles className="size-3 text-primary" /> : null}
        {label}
        <span className="text-muted-foreground tabular">{count}</span>
      </Link>
    );
  };

  return (
    <>
      <PageHeader
        title="Clientes"
        description="CRM con historial de compras, segmentación automática y detección de recompras."
        actions={
          <>
            <Button asChild variant="outline">
              <a href="/api/reports/customers" download>
                <Download /> Exportar CSV
              </a>
            </Button>
            {newButton}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-2">
        {chip("", "Todos", all.length)}
        {chip("recompra", "Podrían recomprar", repurchaseCount)}
        {SEGMENTS.map((s) => chip(s, SEGMENT_LABELS[s], counts.get(s) ?? 0))}
      </div>

      <Card>
        <CardHeader>
          <form className="flex w-full flex-col gap-2 sm:flex-row" action="/customers">
            {segment ? <input type="hidden" name="segment" value={segment} /> : null}
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={q} placeholder="Buscar por nombre, email o teléfono…" className="pl-9" aria-label="Buscar clientes" />
            </div>
            <NativeSelect name="status" defaultValue={status} className="sm:w-40" aria-label="Estado">
              <option value="active">Activos</option>
              <option value="archived">Archivados</option>
            </NativeSelect>
            <Button type="submit" variant="secondary">
              Buscar
            </Button>
          </form>
        </CardHeader>
        {pageRows.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={Users}
              title={ds.customers.length === 0 ? "Todavía no hay clientes" : "Sin resultados"}
              description={ds.customers.length === 0 ? "Registrá tus clientes para ver su historial y segmentarlos automáticamente." : "Probá con otro filtro o búsqueda."}
              action={ds.customers.length === 0 ? newButton : undefined}
            />
          </CardContent>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Cliente</TableHead>
                  <TableHead>Segmento</TableHead>
                  <TableHead className="text-right">Compras</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="hidden md:table-cell">Última compra</TableHead>
                  <TableHead className="hidden lg:table-cell pr-5">Recompra</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((c) => {
                  const raw = byId.get(c.customerId);
                  return (
                    <TableRow key={c.customerId}>
                      <TableCell className="pl-5">
                        <Link href={`/customers/${c.customerId}`} className="font-medium hover:text-primary">
                          {c.name}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{raw?.email ?? raw?.phone ?? "Sin contacto"}</span>
                      </TableCell>
                      <TableCell>
                        <SegmentBadge segment={c.segment} />
                      </TableCell>
                      <TableCell className="text-right tabular">{c.orders}</TableCell>
                      <TableCell className="text-right font-medium tabular">{money(c.totalSpent)}</TableCell>
                      <TableCell className="hidden text-muted-foreground md:table-cell">
                        {c.lastPurchase ? `${formatDate(c.lastPurchase)} · hace ${c.daysSinceLast} d` : "—"}
                      </TableCell>
                      <TableCell className="hidden pr-5 lg:table-cell">
                        {c.repurchase ? (
                          <Badge variant={c.repurchase.score >= 70 ? "default" : "secondary"} title={c.repurchase.reason}>
                            {c.repurchase.score}/100 · ~{formatDate(c.repurchase.expectedDate)}
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} basePath="/customers" params={{ q, segment, status: status === "archived" ? status : undefined }} />
          </>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">
        La segmentación se calcula con las ventas registradas de los últimos 36 meses. “Podrían recomprar” se basa en la frecuencia habitual de compra de cada cliente.
      </p>
    </>
  );
}
