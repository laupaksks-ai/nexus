import "server-only";
import type { TenantContext } from "@/lib/auth/session";

export const SEGMENTS = {
  all: "Todos",
  frequent: "Frecuentes",
  new: "Nuevos",
  inactive: "Inactivos",
  vip: "VIP",
  cancels: "Cancelan seguido",
  archived: "Archivados",
} as const;
export type Segment = keyof typeof SEGMENTS;

export function isSegment(v: unknown): v is Segment {
  return typeof v === "string" && v in SEGMENTS;
}

export interface CustomerStatsRow {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  created_at: string;
  archived_at: string | null;
  marketing_consent: boolean;
  visits: number;
  first_visit: string | null;
  last_visit: string | null;
  next_visit: string | null;
  cancellations: number;
  no_shows: number;
  total_spent: number;
  usual_employee_id: string | null;
}

const DAY = 86_400_000;
/** Reglas de segmentación (documentadas en PROJECT_STATUS.md). */
export const SEGMENT_RULES = { frequentMinVisits: 3, activeDays: 60, newDays: 30, cancelMin: 2 } as const;

const COLUMNS = "id, full_name, phone, email, created_at, archived_at, marketing_consent, visits, first_visit, last_visit, next_visit, cancellations, no_shows, total_spent, usual_employee_id";

/** Clientes con métricas. RLS (vista security_invoker) limita al barbero a los suyos. */
export async function listCustomers(ctx: TenantContext, opts: { segment: Segment; q?: string; vipMin: number; page: number; pageSize: number; now?: Date }) {
  const now = opts.now ?? new Date();
  const since = (days: number) => new Date(now.getTime() - days * DAY).toISOString();
  let q = ctx.supabase.from("customer_stats").select(COLUMNS, { count: "exact" }).eq("tenant_id", ctx.tenant.id);
  q = opts.segment === "archived" ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  switch (opts.segment) {
    case "frequent":
      q = q.gte("visits", SEGMENT_RULES.frequentMinVisits).gte("last_visit", since(SEGMENT_RULES.activeDays));
      break;
    case "new":
      q = q.gte("created_at", since(SEGMENT_RULES.newDays));
      break;
    case "inactive":
      q = q.gt("visits", 0).lt("last_visit", since(SEGMENT_RULES.activeDays)).is("next_visit", null);
      break;
    case "vip":
      q = q.gte("visits", opts.vipMin);
      break;
    case "cancels":
      q = q.or(`cancellations.gte.${SEGMENT_RULES.cancelMin},no_shows.gte.${SEGMENT_RULES.cancelMin}`);
      break;
  }
  const term = opts.q?.trim().slice(0, 60);
  if (term) {
    const digits = term.replace(/\D/g, "");
    q = digits.length >= 4 ? q.like("phone", `%${digits}%`) : q.ilike("full_name", `%${term.replace(/[%_\\,()]/g, "")}%`);
  }
  const from = opts.page * opts.pageSize;
  const { data, error, count } = await q
    .order(opts.segment === "vip" || opts.segment === "frequent" ? "visits" : "full_name", { ascending: !(opts.segment === "vip" || opts.segment === "frequent") })
    .range(from, from + opts.pageSize - 1);
  if (error) throw error;
  const rows = (data ?? []).map((r) => ({ ...r, visits: Number(r.visits), cancellations: Number(r.cancellations), no_shows: Number(r.no_shows), total_spent: Number(r.total_spent) })) as CustomerStatsRow[];
  return { rows, total: count ?? rows.length };
}
