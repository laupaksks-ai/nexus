import type { Role } from "@/lib/auth/permissions";

export type SubscriptionStatus = "trial" | "active" | "past_due" | "suspended" | "cancelled";
export type AppointmentStatus = "pending" | "confirmed" | "completed" | "cancelled" | "no_show";

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  timezone: string;
  currency: string;
  is_demo: boolean;
  created_at: string;
}

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
}

export interface AccessStatus {
  status: SubscriptionStatus;
  plan_code: string;
  plan_name: string;
  trial_ends_at: string | null;
  current_period_end: string | null;
}

export interface Plan {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price: number;
  currency: string;
  billing_interval: "month" | "year";
  trial_days: number;
  features: string[];
  limits: Record<string, unknown>;
  is_default: boolean;
  sort_order: number;
}

export interface MembershipSummary {
  tenant: Tenant;
  role: Role;
}

export interface PeriodMetrics {
  from: string;
  to: string;
  appointments: number;
  completed: number;
  cancelled: number;
  no_show: number;
  scheduled: number;
  booked_minutes: number;
  available_minutes: number;
  occupancy: number | null;
  revenue: number | null;
  tips: number | null;
  avg_ticket: number | null;
  new_customers: number;
  active_staff: number;
}

export interface DashboardSummary {
  timezone: string;
  can_view_money: boolean;
  scoped_to_own: boolean;
  range: PeriodMetrics;
  previous: PeriodMetrics;
  today: PeriodMetrics;
  month: PeriodMetrics;
  series: { date: string; appointments: number; revenue: number | null }[];
}
