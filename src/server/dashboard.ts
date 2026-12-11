import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import type { AlertSeverity, HealthStatus } from "@/types/domain";

export interface DashboardSummary {
  animals_total: number;
  animals_registered: number;
  follow_up: number;
  by_species: { species_id: string; name: string; count: number }[];
  by_status: Partial<Record<HealthStatus, number>>;
  incidents_active: number;
  incidents_critical: number;
  outbreaks_suspected: number;
  alerts: Partial<Record<AlertSeverity, number>>;
  inspections_30d: number;
  inspections_month: number;
  vaccinations_upcoming: number;
  vaccinations_overdue: number;
  dewormings_pending: number;
  tasks_overdue: number;
  tasks_today: number;
  activity: { week: string; inspections: number; incidents: number }[];
}

export async function getDashboardSummary(ctx: OrgContext, today: string): Promise<DashboardSummary> {
  const { data, error } = await ctx.supabase.rpc("dashboard_summary", { p_org: ctx.org.id, p_today: today });
  if (error) throw error;
  return data as DashboardSummary;
}
