import type { PlanTier } from "@/types/domain";

export const PLAN_LABELS: Record<PlanTier, string> = {
  free: "Free",
  pro: "Pro",
  business: "Business",
  enterprise: "Enterprise",
};

export const PLAN_ORDER: PlanTier[] = ["free", "pro", "business", "enterprise"];

/** Plans that can be purchased self-service (Enterprise is sales-led). */
export const SELF_SERVICE_PLANS: PlanTier[] = ["pro", "business"];

export const USAGE_LABELS: Record<string, string> = {
  users: "Usuarios",
  records: "Registros",
  ai_requests: "Consultas de IA (mes)",
  reports: "Informes exportados (mes)",
};
