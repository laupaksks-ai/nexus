import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pagination } from "@/components/shared/pagination";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Auditoría" };

const PAGE = 50;

const ENTITY_LABELS: Record<string, string> = {
  products: "Producto",
  categories: "Categoría",
  suppliers: "Proveedor",
  customers: "Cliente",
  payment_methods: "Medio de pago",
  memberships: "Usuario",
  role_permissions: "Permiso",
  organizations: "Comercio",
  sales: "Venta",
  cash_sessions: "Caja",
  finance_movements: "Finanzas",
  purchases: "Compra",
};

const ACTION_LABELS: Record<string, string> = { insert: "Alta", update: "Modificación", delete: "Baja" };

function describe(action: string, summary: string | null, newData: Record<string, unknown> | null, oldData: Record<string, unknown> | null) {
  if (summary) return summary;
  const data = newData ?? oldData ?? {};
  const name = (data.name ?? data.permission ?? data.role ?? "") as string;
  if (action === "update" && newData && oldData) {
    const changed = Object.keys(newData).filter((k) => !["updated_at"].includes(k) && JSON.stringify(newData[k]) !== JSON.stringify(oldData[k]));
    return `${name}${changed.length ? ` — cambió: ${changed.join(", ")}` : ""}`;
  }
  return String(name);
}

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const ctx = await requireOrg("audit:view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const { data, count, error } = await ctx.supabase
    .from("audit_logs")
    .select("id, actor_id, action, entity, entity_id, summary, old_data, new_data, created_at", { count: "exact" })
    .eq("org_id", ctx.org.id)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (error) throw error;
  const actorIds = [...new Set((data ?? []).map((r) => r.actor_id).filter(Boolean))] as string[];
  const { data: profiles } = actorIds.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
  const who = new Map((profiles ?? []).map((p) => [p.id, p.full_name || p.email || "Usuario"]));

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Auditoría</CardTitle>
          <CardDescription>Quién hizo cada operación y cuándo. Los registros de auditoría no se pueden modificar.</CardDescription>
        </div>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Fecha</TableHead>
              <TableHead>Usuario</TableHead>
              <TableHead>Operación</TableHead>
              <TableHead>Detalle</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(data ?? []).map((r) => (
              <TableRow key={r.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground tabular">{formatDateTime(r.created_at, ctx.org.timezone)}</TableCell>
                <TableCell className="whitespace-nowrap">{r.actor_id ? (who.get(r.actor_id) ?? "Usuario") : "Sistema"}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {ENTITY_LABELS[r.entity] ?? r.entity} · {ACTION_LABELS[r.action] ?? r.action}
                </TableCell>
                <TableCell className="max-w-md truncate text-muted-foreground" title={describe(r.action, r.summary, r.new_data, r.old_data)}>
                  {describe(r.action, r.summary, r.new_data, r.old_data)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <div className="-mx-5 mt-4"><Pagination page={page} pageSize={PAGE} total={count ?? 0} basePath="/settings/audit" params={{}} /></div>
      </CardContent>
    </Card>
  );
}
