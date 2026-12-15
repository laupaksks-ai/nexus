import type { Metadata } from "next";
import { Pencil, Plus, Scissors } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { formatMinutes, formatMoney } from "@/lib/format";
import { ServiceDialog, ToggleServiceButton, type ServiceRow } from "@/modules/services/service-forms";

export const metadata: Metadata = { title: "Servicios" };

export default async function ServicesPage() {
  const ctx = await requireTenant();
  const manage = can(ctx.role, "services:manage");
  const [{ data, error }, { data: links }] = await Promise.all([
    ctx.supabase
      .from("services")
      .select("id, name, description, duration_min, buffer_min, price, deposit_amount, active")
      .eq("tenant_id", ctx.tenant.id)
      .order("active", { ascending: false })
      .order("sort_order")
      .order("name"),
    ctx.supabase.from("employee_services").select("service_id").eq("tenant_id", ctx.tenant.id),
  ]);
  if (error) throw error;
  const services = (data ?? []).map((s) => ({ ...s, price: Number(s.price), deposit_amount: Number(s.deposit_amount) })) as ServiceRow[];
  const staffCount = new Map<string, number>();
  for (const l of links ?? []) staffCount.set(l.service_id, (staffCount.get(l.service_id) ?? 0) + 1);
  const cur = ctx.tenant.currency;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Servicios"
        description="Catálogo con duración, margen y precio. Cada barbero ofrece los servicios que le habilites en Equipo."
        actions={
          manage ? (
            <ServiceDialog
              trigger={
                <Button>
                  <Plus /> Nuevo servicio
                </Button>
              }
            />
          ) : null
        }
      />
      {services.length === 0 ? (
        <EmptyState icon={Scissors} title="Todavía no hay servicios" description="Creá tu primer servicio para empezar a recibir reservas." />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {services.map((s) => {
                const staff = staffCount.get(s.id) ?? 0;
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 font-medium">
                        <span className="truncate">{s.name}</span>
                        {!s.active ? <Badge variant="secondary">Pausado</Badge> : null}
                        {s.active && staff === 0 ? <Badge variant="warning">Sin barberos</Badge> : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {formatMinutes(s.duration_min)}
                        {s.buffer_min ? ` + ${s.buffer_min} min de margen` : ""} · {staff} {staff === 1 ? "barbero" : "barberos"}
                        {s.deposit_amount > 0 ? ` · seña ${formatMoney(s.deposit_amount, cur)}` : ""}
                      </p>
                    </div>
                    <p className="font-semibold tabular-nums">{formatMoney(s.price, cur)}</p>
                    {manage ? (
                      <div className="flex items-center gap-1">
                        <ToggleServiceButton id={s.id} active={s.active} />
                        <ServiceDialog
                          service={s}
                          trigger={
                            <Button variant="ghost" size="icon-sm" aria-label={`Editar ${s.name}`}>
                              <Pencil />
                            </Button>
                          }
                        />
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
