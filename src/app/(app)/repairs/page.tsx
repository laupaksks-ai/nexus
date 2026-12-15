import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { isPast } from "@/lib/dates";
import { formatDateIn, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isRepairStatus, REPAIR_STATUSES, STATUS_LABELS, STATUS_TONES } from "@/modules/repairs/status";
import { getTeam } from "@/modules/tenants/queries";

export const metadata: Metadata = { title: "Reparaciones" };

const PAGE_SIZE = 25;
const QUICK = [
  { key: "open", label: "En curso" },
  { key: "ready", label: "Listas para retirar" },
  { key: "overdue", label: "Atrasadas" },
  { key: "delivered", label: "Entregadas" },
  { key: "all", label: "Todas" },
] as const;

export default async function RepairsPage({ searchParams }: PageProps<"/repairs">) {
  const ctx = await requireTenant("repairs:read");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const status = sp.status === "all" || sp.status === "overdue" ? sp.status : sp.status === "open" || sp.status === undefined ? "open" : isRepairStatus(sp.status) ? sp.status : "open";
  const team = await getTeam(ctx);
  const technician = typeof sp.tech === "string" && team.some((m) => m.id === sp.tech) ? sp.tech : "";
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));

  const { data, error } = await ctx.supabase.rpc("search_repair_orders", {
    p_tenant: ctx.tenant.id,
    p_query: q || null,
    p_status: status === "all" ? null : status,
    p_technician: technician || null,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  });
  if (error) throw error;
  const rows = data ?? [];
  const total = rows[0]?.total_count ?? 0;
  const names = new Map(team.map((m) => [m.id, m.name]));
  const canWrite = can(ctx.role, "repairs:write") && ctx.access === "full";
  const filtered = Boolean(q || technician || status !== "open");
  const params = { q, status: status === "open" ? undefined : status, tech: technician || undefined };

  return (
    <>
      <PageHeader
        eyebrow="Taller"
        title="Reparaciones"
        description="Órdenes de trabajo con estado, presupuesto, repuestos y pagos."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href="/repairs/new">
                <Plus /> Recibir equipo
              </Link>
            </Button>
          ) : null
        }
      />

      <nav aria-label="Filtro rápido" className="-mx-1 mb-3 flex gap-1 overflow-x-auto px-1 pb-1">
        {QUICK.map((f) => {
          const sp2 = new URLSearchParams();
          if (q) sp2.set("q", q);
          if (technician) sp2.set("tech", technician);
          if (f.key !== "open") sp2.set("status", f.key);
          const active = status === f.key;
          return (
            <Link
              key={f.key}
              href={`/repairs${sp2.size ? `?${sp2}` : ""}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors",
                active ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </Link>
          );
        })}
      </nav>

      <FilterForm action="/repairs" className="mb-4 grid gap-2 sm:grid-cols-[1fr_200px_200px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="N.º de orden, cliente, teléfono, equipo o IMEI" className="pl-9" aria-label="Buscar órdenes" />
        </div>
        <NativeSelect name="status" defaultValue={status === "open" ? "" : status} aria-label="Estado">
          <option value="">En curso</option>
          <option value="all">Todas</option>
          {REPAIR_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="tech" defaultValue={technician} aria-label="Técnico">
          <option value="">Todos los técnicos</option>
          {team.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === ctx.user.id ? `${m.name} (yo)` : m.name}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="outline">
          Buscar
        </Button>
      </FilterForm>

      {rows.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title={filtered ? "No hay órdenes con esos filtros" : "No hay reparaciones en curso"}
          description={filtered ? "Probá con otra búsqueda o estado." : "Cuando recibas un equipo, la orden aparece acá."}
          action={
            canWrite && !filtered ? (
              <Button asChild>
                <Link href="/repairs/new">
                  <Plus /> Recibir equipo
                </Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Orden</TableHead>
                <TableHead className="hidden md:table-cell">Equipo</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden lg:table-cell">Técnico</TableHead>
                <TableHead className="hidden sm:table-cell">Entrega</TableHead>
                <TableHead className="text-right">Importe</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((o) => {
                const st = o.status as (typeof REPAIR_STATUSES)[number];
                const totalPrice = o.final_price ?? o.quoted_price;
                const balance = (totalPrice ?? 0) - (o.amount_paid ?? 0);
                const overdue = !["ready", "delivered", "canceled"].includes(st) && isPast(o.estimated_delivery_at);
                return (
                  <TableRow key={o.id} className="relative">
                    <TableCell>
                      <Link href={`/repairs/${o.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                        {o.order_number}
                      </Link>
                      <div className="text-xs text-muted-foreground">{o.customer_name}</div>
                      <div className="text-xs text-muted-foreground md:hidden">
                        {o.device_brand} {o.device_model}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <div>
                        {o.device_brand} {o.device_model}
                      </div>
                      <div className="max-w-[260px] truncate text-xs text-muted-foreground">{o.reported_issue}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_TONES[st]}>{STATUS_LABELS[st]}</Badge>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{o.technician_id ? (names.get(o.technician_id) ?? "—") : "Sin asignar"}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {st === "delivered" ? (
                        <span className="text-muted-foreground">{formatDateIn(o.delivered_at, ctx.tenant.timezone)}</span>
                      ) : o.estimated_delivery_at ? (
                        <span className={overdue ? "font-medium text-destructive" : ""}>
                          {formatDateIn(o.estimated_delivery_at, ctx.tenant.timezone)}
                          {overdue ? " · demorada" : ""}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular">
                      {totalPrice !== null ? formatMoney(totalPrice) : <span className="text-muted-foreground">Sin presupuesto</span>}
                      {totalPrice !== null && balance > 0 && st !== "canceled" ? <div className="text-xs text-warning">Saldo {formatMoney(balance)}</div> : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/repairs" params={params} />
          </div>
        </Card>
      )}
    </>
  );
}
