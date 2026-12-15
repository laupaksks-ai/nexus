import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search, Users } from "lucide-react";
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
import { formatDate } from "@/lib/format";
import { CONTACT_LABELS, SEGMENT_LABELS, SEGMENTS, type ContactPreference, type Segment } from "@/modules/customers/schema";

export const metadata: Metadata = { title: "Clientes" };

const PAGE_SIZE = 25;

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const ctx = await requireTenant("customers:read");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.slice(0, 80) : "";
  const segment = typeof sp.segment === "string" && (SEGMENTS as readonly string[]).includes(sp.segment) ? sp.segment : "";
  const archived = sp.archived === "1";
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));

  const { data, error } = await ctx.supabase.rpc("search_customers", {
    p_tenant: ctx.tenant.id,
    p_query: q || null,
    p_segment: segment || null,
    p_archived: archived,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  });
  if (error) throw error;
  const rows = data ?? [];
  const total = rows[0]?.total_count ?? 0;
  const canWrite = can(ctx.role, "customers:write") && ctx.access === "full";

  return (
    <>
      <PageHeader
        eyebrow="CRM"
        title="Clientes"
        description="Historial, equipos, preferencias de contacto y consentimiento de cada cliente."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href="/customers/new">
                <Plus /> Nuevo cliente
              </Link>
            </Button>
          ) : null
        }
      />

      <FilterForm action="/customers" className="mb-4 grid gap-2 sm:grid-cols-[1fr_180px_160px_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Nombre, teléfono o correo" className="pl-9" aria-label="Buscar clientes" />
        </div>
        <NativeSelect name="segment" defaultValue={segment} aria-label="Segmento">
          <option value="">Todos los segmentos</option>
          {SEGMENTS.map((s) => (
            <option key={s} value={s}>
              {SEGMENT_LABELS[s]}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="archived" defaultValue={archived ? "1" : ""} aria-label="Estado">
          <option value="">Activos</option>
          <option value="1">Archivados</option>
        </NativeSelect>
        <Button type="submit" variant="outline">
          Buscar
        </Button>
      </FilterForm>

      {rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title={q || segment || archived ? "No hay clientes con esos filtros" : "Todavía no cargaste clientes"}
          description={q || segment || archived ? "Probá con otra búsqueda." : "Se crean acá o al recibir un equipo en una nueva orden."}
          action={
            canWrite && !q && !segment && !archived ? (
              <Button asChild>
                <Link href="/customers/new">
                  <Plus /> Nuevo cliente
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
                <TableHead>Cliente</TableHead>
                <TableHead className="hidden md:table-cell">Contacto</TableHead>
                <TableHead className="hidden sm:table-cell">Segmento</TableHead>
                <TableHead className="text-right">Órdenes</TableHead>
                <TableHead className="hidden lg:table-cell">Última visita</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id} className="relative">
                  <TableCell>
                    <Link href={`/customers/${c.id}`} className="font-medium after:absolute after:inset-0 hover:text-brand">
                      {c.full_name}
                    </Link>
                    <div className="text-xs text-muted-foreground md:hidden">{c.phone ?? c.email ?? ""}</div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <div>{c.phone ?? "—"}</div>
                    <div className="text-xs text-muted-foreground">
                      {CONTACT_LABELS[c.contact_preference as ContactPreference]}
                      {c.marketing_consent ? " · acepta promociones" : ""}
                    </div>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <Badge variant={c.segment === "vip" ? "default" : c.segment === "problematic" ? "destructive" : "secondary"}>{SEGMENT_LABELS[c.segment as Segment]}</Badge>
                  </TableCell>
                  <TableCell className="text-right tabular">{c.repairs_count ?? 0}</TableCell>
                  <TableCell className="hidden text-muted-foreground lg:table-cell">{c.last_repair_at ? formatDate(c.last_repair_at) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/customers" params={{ q, segment, archived: archived ? "1" : undefined }} />
          </div>
        </Card>
      )}
    </>
  );
}
