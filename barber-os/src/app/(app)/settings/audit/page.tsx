import type { Metadata } from "next";
import { History } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Auditoría" };

const ENTITY: Record<string, string> = {
  tenants: "Barbería",
  memberships: "Equipo",
  invitations: "Invitación",
  subscriptions: "Suscripción",
  services: "Servicio",
  employees: "Barbero",
  employee_services: "Servicio del barbero",
  working_hours: "Horario",
  breaks: "Descanso",
  customers: "Cliente",
  appointments: "Turno",
  payments: "Cobro",
  plans: "Plan",
};
const ACTION: Record<string, string> = { insert: "Alta", update: "Modificación", delete: "Baja" };
const PAGE = 50;

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const ctx = await requireTenant("audit:view");
  const sp = await searchParams;
  const page = Math.max(0, Math.min(200, Number.parseInt(typeof sp.page === "string" ? sp.page : "0", 10) || 0));
  const { data, error } = await ctx.supabase
    .from("audit_logs")
    .select("id, actor_id, action, entity, entity_id, created_at")
    .eq("tenant_id", ctx.tenant.id)
    .order("id", { ascending: false })
    .range(page * PAGE, page * PAGE + PAGE);
  if (error) throw error;
  const rows = (data ?? []).slice(0, PAGE);
  const hasMore = (data?.length ?? 0) > PAGE;
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter(Boolean))] as string[];
  const { data: profiles } = actorIds.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
  const names = new Map((profiles ?? []).map((p) => [p.id, p.full_name ?? p.email ?? "Usuario"]));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Auditoría</CardTitle>
        <CardDescription>Registro inmutable de cambios: quién hizo qué y cuándo. Nadie puede editarlo ni borrarlo.</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <EmptyState icon={History} title="Sin movimientos" />
        ) : (
          <>
            <div className="-mx-2 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Persona</TableHead>
                    <TableHead>Acción</TableHead>
                    <TableHead>Registro</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="whitespace-nowrap tabular text-muted-foreground">{formatDateTime(r.created_at, ctx.tenant.timezone)}</TableCell>
                      <TableCell>{r.actor_id ? (names.get(r.actor_id) ?? "Usuario") : "Sistema"}</TableCell>
                      <TableCell>{ACTION[r.action] ?? r.action}</TableCell>
                      <TableCell className="text-muted-foreground">{ENTITY[r.entity] ?? r.entity}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <div className="mt-4 flex justify-between text-sm">
              {page > 0 ? (
                <a href={`?page=${page - 1}`} className="text-muted-foreground hover:text-foreground">
                  ← Más recientes
                </a>
              ) : (
                <span />
              )}
              {hasMore ? (
                <a href={`?page=${page + 1}`} className="text-muted-foreground hover:text-foreground">
                  Anteriores →
                </a>
              ) : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
