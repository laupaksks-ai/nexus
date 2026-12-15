import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Download, Search, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatDate, formatMoney } from "@/lib/format";
import { readBookingSettings } from "@/lib/validation/booking";
import { cn } from "@/lib/utils";
import { SEGMENTS, isSegment, listCustomers } from "@/server/customers";

export const metadata: Metadata = { title: "Clientes" };
const PAGE_SIZE = 50;

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const ctx = await requireTenant();
  const sp = await searchParams;
  const segment = isSegment(sp.segment) ? sp.segment : "all";
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = Math.max(0, Math.min(1000, Number(sp.page) || 0));
  const { data: tenant } = await ctx.supabase.from("tenants").select("booking_settings").eq("id", ctx.tenant.id).single();
  const vipMin = readBookingSettings(tenant?.booking_settings).vip_min_visits;
  const { rows, total } = await listCustomers(ctx, { segment, q, vipMin, page, pageSize: PAGE_SIZE });
  const tz = ctx.tenant.timezone;
  const money = can(ctx.role, "finance:view");
  const link = (params: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    const merged = { segment, q, ...params };
    for (const [k, v] of Object.entries(merged)) if (v !== undefined && v !== "" && !(k === "segment" && v === "all") && !(k === "page" && String(v) === "0")) u.set(k, String(v));
    const s = u.toString();
    return s ? `/customers?${s}` : "/customers";
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description={can(ctx.role, "customers:view") ? "Fichas, historial y métricas de cada cliente." : "Los clientes que atendiste o tenés agendados."}
        actions={
          can(ctx.role, "customers:export") ? (
            <a href="/customers/export" download className="pressable inline-flex h-9 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium hover:bg-accent">
              <Download className="size-4" /> Exportar CSV
            </a>
          ) : null
        }
      />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" aria-label="Segmentos">
          {Object.entries(SEGMENTS).map(([key, label]) => (
            <Link
              key={key}
              href={link({ segment: key, page: 0 })}
              aria-current={segment === key ? "page" : undefined}
              className={cn("pressable shrink-0 rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:bg-accent/60 hover:text-foreground", segment === key && "bg-secondary text-foreground")}
            >
              {label}
            </Link>
          ))}
        </nav>
        <form action="/customers" className="relative sm:ml-auto sm:w-64">
          {segment !== "all" ? <input type="hidden" name="segment" value={segment} /> : null}
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <label htmlFor="customer-q" className="sr-only">
            Buscar
          </label>
          <input id="customer-q" name="q" defaultValue={q} placeholder="Nombre o teléfono" className="h-9 w-full rounded-lg border border-input bg-card/60 pl-8 pr-3 text-sm" />
        </form>
      </div>
      <p className="text-xs text-muted-foreground">
        {segment === "frequent" && "3 o más visitas y la última en los últimos 60 días. "}
        {segment === "new" && "Registrados en los últimos 30 días. "}
        {segment === "inactive" && "Sin visitas en los últimos 60 días y sin turnos próximos. "}
        {segment === "vip" && `${vipMin} o más visitas (configurable en Reservas). `}
        {segment === "cancels" && "2 o más cancelaciones o ausencias. "}
        {total} {total === 1 ? "cliente" : "clientes"}
      </p>
      {rows.length === 0 ? (
        <EmptyState icon={UserRound} title="No hay clientes en este filtro" description="Los clientes se crean al reservar online o al agendar desde la agenda." />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {rows.map((c) => (
                <li key={c.id}>
                  <Link href={`/customers/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/30 sm:px-6">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate font-medium">
                        {c.full_name}
                        {c.visits >= vipMin ? <Badge>VIP</Badge> : null}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {c.phone} · {c.visits} {c.visits === 1 ? "visita" : "visitas"}
                        {c.last_visit ? ` · última ${formatDate(c.last_visit, tz)}` : ""}
                        {c.next_visit ? ` · próxima ${formatDate(c.next_visit, tz, { day: "numeric", month: "short" })}` : ""}
                        {c.cancellations + c.no_shows > 0 ? ` · ${c.cancellations + c.no_shows} canc./ausencias` : ""}
                      </p>
                    </div>
                    {money ? <p className="hidden text-sm tabular-nums text-muted-foreground sm:block">{formatMoney(c.total_spent, ctx.tenant.currency)}</p> : null}
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
      {total > PAGE_SIZE ? (
        <div className="flex justify-between text-sm">
          {page > 0 ? <Link href={link({ page: page - 1 })}>← Anteriores</Link> : <span />}
          {(page + 1) * PAGE_SIZE < total ? <Link href={link({ page: page + 1 })}>Siguientes →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
