import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Plus, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireTenant } from "@/lib/auth/session";
import { NewEmployeeDialog } from "@/modules/staff/employee-forms";
import { getMemberOptions } from "@/server/staff";

export const metadata: Metadata = { title: "Equipo" };

export default async function StaffPage() {
  const ctx = await requireTenant();
  const manage = can(ctx.role, "employees:manage");
  const [{ data: employees, error }, { data: services }, { data: hours }, members] = await Promise.all([
    ctx.supabase.from("employees").select("id, display_name, color, active, user_id, commission_rate").eq("tenant_id", ctx.tenant.id).order("active", { ascending: false }).order("display_name"),
    ctx.supabase.from("employee_services").select("employee_id").eq("tenant_id", ctx.tenant.id),
    ctx.supabase.from("working_hours").select("employee_id, weekday").eq("tenant_id", ctx.tenant.id),
    manage ? getMemberOptions(ctx) : Promise.resolve([]),
  ]);
  if (error) throw error;
  const svc = new Map<string, number>();
  for (const s of services ?? []) svc.set(s.employee_id, (svc.get(s.employee_id) ?? 0) + 1);
  const days = new Map<string, Set<number>>();
  for (const h of hours ?? []) (days.get(h.employee_id) ?? days.set(h.employee_id, new Set()).get(h.employee_id)!).add(h.weekday);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Equipo"
        description="Barberos, servicios que ofrecen, horarios y ausencias. Los accesos y roles se gestionan en Configuración → Equipo."
        actions={
          manage ? (
            <NewEmployeeDialog
              members={members}
              trigger={
                <Button>
                  <Plus /> Nuevo barbero
                </Button>
              }
            />
          ) : null
        }
      />
      {(employees ?? []).length === 0 ? (
        <EmptyState icon={Users} title="Todavía no hay barberos" description="Agregá a quienes atienden para poder asignarles turnos." />
      ) : (
        <Card>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {(employees ?? []).map((e) => {
                const nSvc = svc.get(e.id) ?? 0;
                const nDays = days.get(e.id)?.size ?? 0;
                return (
                  <li key={e.id}>
                    <Link href={`/team/${e.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-accent/30 sm:px-6">
                      <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: e.color }} aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 font-medium">
                          <span className="truncate">{e.display_name}</span>
                          {!e.active ? <Badge variant="secondary">Inactivo</Badge> : null}
                          {e.user_id && e.user_id === ctx.user.id ? <span className="text-xs font-normal text-muted-foreground">(vos)</span> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {nSvc} {nSvc === 1 ? "servicio" : "servicios"} · {nDays ? `${nDays} ${nDays === 1 ? "día" : "días"} por semana` : "sin horario"}
                          {e.user_id ? "" : " · sin cuenta"}
                        </p>
                      </div>
                      {e.active && (nSvc === 0 || nDays === 0) ? <Badge variant="warning">No recibe reservas</Badge> : null}
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </Link>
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
