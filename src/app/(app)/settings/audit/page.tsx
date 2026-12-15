import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/shared/pagination";
import { requireTenant } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Auditoría" };

const PAGE_SIZE = 50;

const ACTION_LABELS: Record<string, string> = {
  insert: "Creó",
  update: "Modificó",
  delete: "Eliminó",
};

const ENTITY_LABELS: Record<string, string> = {
  tenants: "datos del negocio",
  tenant_members: "empleado",
  subscriptions: "suscripción",
  customers: "cliente",
  devices: "dispositivo",
  repair_orders: "orden de reparación",
  repair_parts: "repuesto de una orden",
  products: "producto",
  warranty_policies: "política de garantía",
  warranties: "garantía",
  payments: "pago",
  expenses: "egreso",
  sales: "venta",
  cash_registers: "caja",
  payment_methods: "método de pago",
};

const FILTERS: { key: string; label: string }[] = [
  { key: "", label: "Todo" },
  { key: "repair_orders", label: "Reparaciones" },
  { key: "customers", label: "Clientes" },
  { key: "products", label: "Inventario" },
  { key: "payments", label: "Pagos" },
  { key: "expenses", label: "Egresos" },
  { key: "cash_registers", label: "Caja" },
  { key: "tenant_members", label: "Empleados" },
  { key: "tenants", label: "Negocio" },
];

function describe(action: string, entity: string) {
  const what = ENTITY_LABELS[entity] ?? entity;
  if (ACTION_LABELS[action]) return `${ACTION_LABELS[action]} ${what}`;
  return `${action.replaceAll("_", " ")} · ${what}`;
}

function formatValue(v: unknown) {
  if (v === null || v === undefined || v === "") return "∅";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  const ctx = await requireTenant("audit:read");
  const sp = await searchParams;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const entity = typeof sp.entity === "string" && FILTERS.some((f) => f.key === sp.entity) ? sp.entity : "";

  let query = ctx.supabase
    .from("audit_logs")
    .select("id, actor_id, action, entity, entity_id, old_data, new_data, metadata, created_at", { count: "exact" })
    .eq("tenant_id", ctx.tenant.id);
  if (entity) query = query.eq("entity", entity);
  const { data, count, error } = await query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (error) throw error;
  const actorIds = [...new Set((data ?? []).map((l) => l.actor_id).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length ? await ctx.supabase.from("profiles").select("id, full_name, email").in("id", actorIds) : { data: [] };
  const actorName = new Map((actors ?? []).map((a) => [a.id, a.full_name || a.email || "Usuario"]));

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Registro de auditoría</CardTitle>
          <CardDescription>
            Cada alta, modificación, anulación y eliminación queda registrada por la base de datos con su autor y los valores anteriores. Es de solo lectura:
            nadie puede editarlo ni borrarlo desde la aplicación.
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <nav aria-label="Filtrar por tipo" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f.key || "all"}
              href={f.key ? `/settings/audit?entity=${f.key}` : "/settings/audit"}
              aria-current={entity === f.key ? "page" : undefined}
              className={cn(
                "rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground",
                entity === f.key && "border-primary/40 bg-primary/10 text-primary",
              )}
            >
              {f.label}
            </Link>
          ))}
        </nav>
        {(data ?? []).length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Todavía no hay eventos registrados.</p>
        ) : (
          <>
            <ol className="divide-y divide-border">
              {(data ?? []).map((l) => {
                // En modificaciones, old_data/new_data contienen solo los campos que cambiaron.
                const oldData = (l.old_data ?? {}) as Record<string, unknown>;
                const newData = (l.new_data ?? {}) as Record<string, unknown>;
                const changeKeys = l.action === "update" ? Object.keys(newData) : [];
                const reason = (l.metadata as Record<string, unknown> | null)?.reason;
                return (
                  <li key={l.id} className="grid gap-1 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium">{describe(l.action, l.entity)}</span>
                      {l.action === "delete" ? <Badge variant="destructive">eliminación</Badge> : null}
                      <span className="text-muted-foreground">{l.actor_id ? (actorName.get(l.actor_id) ?? "Ex miembro") : "Sistema"}</span>
                      <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">{formatDateTime(l.created_at)}</span>
                    </div>
                    {typeof reason === "string" ? <p className="text-muted-foreground">Motivo: {reason}</p> : null}
                    {changeKeys.length ? (
                      <ul className="mt-1 grid gap-0.5 font-mono text-xs text-muted-foreground">
                        {changeKeys.slice(0, 8).map((k) => (
                          <li key={k} className="truncate">
                            <span className="text-foreground/80">{k}</span>: {formatValue(oldData[k])} → <span className="text-primary">{formatValue(newData[k])}</span>
                          </li>
                        ))}
                        {changeKeys.length > 8 ? <li>… y {changeKeys.length - 8} campos más</li> : null}
                      </ul>
                    ) : null}
                    {typeof reason !== "string" && !changeKeys.length && Object.keys(l.metadata ?? {}).length ? (
                      <p className="truncate font-mono text-xs text-muted-foreground">{JSON.stringify(l.metadata)}</p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/settings/audit" params={entity ? { entity } : {}} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
