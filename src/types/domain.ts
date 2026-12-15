/** Tipos de dominio compartidos entre servidor y cliente. */

export type TenantAccess = "full" | "read_only";

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  currency: string;
  order_prefix: string;
  is_demo: boolean;
  status: "active" | "suspended";
}

export interface Tenant extends TenantSummary {
  legal_name: string | null;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  country: string;
  receipt_terms: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
}

export type SubscriptionStatus = "trialing" | "active" | "past_due" | "expired" | "canceled" | "suspended";

export interface SubscriptionInfo {
  status: SubscriptionStatus;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  accessUntil: string;
  /** Días hasta access_until (0 si ya venció), calculado al resolver el pedido. */
  daysLeft: number;
  cancelAtPeriodEnd: boolean;
  planCode: string;
  planName: string;
  /** null en una clave = ilimitado */
  limits: Record<string, number | null>;
  features: string[];
}

export const SUBSCRIPTION_STATUS_LABELS: Record<SubscriptionStatus, string> = {
  trialing: "Prueba gratuita",
  active: "Activa",
  past_due: "Pago pendiente",
  expired: "Vencida",
  canceled: "Cancelada",
  suspended: "Suspendida",
};

export interface AuditEntry {
  id: number;
  action: string;
  entity: string;
  entity_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  actor_id: string | null;
}
