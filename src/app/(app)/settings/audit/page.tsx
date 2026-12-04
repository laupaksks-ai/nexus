import Link from "next/link";
import type { Metadata } from "next";
import { ScrollText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { planHasFeature } from "@/server/plans";

export const metadata: Metadata = { title: "Auditoría" };

const PAGE_SIZE = 50;

const ACTION_LABELS: Record<string, string> = {
  insert: "Creó",
  update: "Modificó",
  delete: "Eliminó",
};
const ENTITY_LABELS: Record<string, string> = {
  transactions: "movimiento financiero",
  products: "producto",
  customers: "cliente",
  sales: "venta",
  memberships: "membresía",
  invitations: "invitación",
  organizations: "empresa",
  categories: "categoría",
  subscription: "suscripción",
  subscriptions: "suscripción",
  report: "informe",
  ai: "NEXUS AI",
};

const EVENT_LABELS: Record<string, string> = {
  "report.exported": "Exportó un informe",
  ai_query: "Consultó a NEXUS AI",
  "billing.checkout_started": "Inició la contratación de un plan",
  "billing.cancel_requested": "Solicitó cancelar la suscripción",
  "billing.plan_activated": "Plan activado (confirmado por Mercado Pago)",
  "billing.amount_mismatch": "Pago rechazado: importe no coincide con el plan",
  "billing.status_cancelled": "Suscripción cancelada en Mercado Pago",
  "billing.status_paused": "Suscripción pausada en Mercado Pago",
  "billing.status_active": "Suscripción reactivada en Mercado Pago",
};

function describe(action: string, entity: string) {
  if (EVENT_LABELS[action]) return EVENT_LABELS[action];
  const [verb, ...rest] = action.split(".");
  const what = ENTITY_LABELS[entity] ?? entity;
  if (ACTION_LABELS[verb] && rest.length === 0) return `${ACTION_LABELS[verb]} ${what}`;
  return `${action.replaceAll("_", " ")} · ${what}`;
}

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const ctx = await requireOrg("audit:read");
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));

  if (!(await planHasFeature(ctx, "audit_log"))) {
    return (
      <EmptyState
        icon={ScrollText}
        title="El registro de auditoría está disponible desde el plan Pro"
        description="Los eventos se registran igualmente desde el primer día; al mejorar el plan vas a poder consultarlos completos."
        action={
          <Button asChild>
            <Link href="/settings/billing">Ver planes</Link>
          </Button>
        }
      />
    );
  }

  const { data, count, error } = await ctx.supabase
    .from("audit_logs")
    .select("id, actor_id, action, entity_type, entity_id, metadata, created_at", { count: "exact" })
    .eq("org_id", ctx.org.id)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw error;
  const actorIds = [...new Set((data ?? []).map((l) => l.actor_id).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors ?? []).map((a) => [a.id, a.full_name || a.email || "Usuario"]));

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Registro de auditoría</CardTitle>
          <CardDescription>Cambios y eventos relevantes de la empresa, registrados por la base de datos. Solo lectura.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        {(data ?? []).length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Todavía no hay eventos registrados.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fecha</TableHead>
                  <TableHead>Usuario</TableHead>
                  <TableHead>Evento</TableHead>
                  <TableHead className="hidden md:table-cell">Detalle</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data ?? []).map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatDateTime(l.created_at)}</TableCell>
                    <TableCell>{l.actor_id ? (actorName.get(l.actor_id) ?? "Ex miembro") : "Sistema"}</TableCell>
                    <TableCell>{describe(l.action, l.entity_type)}</TableCell>
                    <TableCell className="hidden max-w-md truncate font-mono text-xs text-muted-foreground md:table-cell" title={JSON.stringify(l.metadata)}>
                      {Object.keys(l.metadata ?? {}).length ? JSON.stringify(l.metadata) : (l.entity_id ?? "")}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/settings/audit" params={{}} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
