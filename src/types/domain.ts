/**
 * Domain types mirroring the Postgres schema (supabase/migrations).
 * Numeric columns arrive from PostgREST as numbers (numeric → JSON number).
 */
import type { Role } from "@/lib/auth/permissions";

export type PlanTier = "free" | "pro" | "business" | "enterprise";
export type SubscriptionStatus = "active" | "pending" | "paused" | "cancelled" | "past_due";
export type TransactionType = "income" | "expense";
export type CategoryKind = "income" | "expense" | "product";
export type PaymentMethod = "cash" | "debit" | "credit" | "transfer" | "mercadopago" | "other";
export type MovementType =
  | "initial"
  | "purchase"
  | "sale"
  | "sale_void"
  | "adjustment_in"
  | "adjustment_out"
  | "return";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  currency: string;
  industry: string | null;
  timezone: string;
  is_demo: boolean;
  created_at: string;
}

export interface Membership {
  org_id: string;
  user_id: string;
  role: Role;
  created_at: string;
}

export interface Plan {
  id: PlanTier;
  name: string;
  description: string;
  price_monthly_ars: number;
  max_users: number | null;
  max_records: number | null;
  max_ai_requests_month: number | null;
  max_reports_month: number | null;
  max_organizations: number | null;
  features: Record<string, boolean>;
  sort_order: number;
}

export interface Subscription {
  org_id: string;
  plan: PlanTier;
  status: SubscriptionStatus;
  provider: string | null;
  provider_subscription_id: string | null;
  pending_plan: PlanTier | null;
  current_period_end: string | null;
}

export interface Category {
  id: string;
  org_id: string;
  name: string;
  kind: CategoryKind;
  color: string | null;
  is_system: boolean;
}

export interface Customer {
  id: string;
  org_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  tax_id: string | null;
  address: string | null;
  tags: string[];
  status: "active" | "archived";
  created_at: string;
  updated_at: string;
}

export interface CustomerNote {
  id: string;
  customer_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
}

export interface Product {
  id: string;
  org_id: string;
  sku: string | null;
  name: string;
  description: string | null;
  category_id: string | null;
  unit: string;
  unit_cost: number;
  sale_price: number;
  stock: number;
  min_stock: number;
  active: boolean;
  created_at: string;
}

export interface Sale {
  id: string;
  org_id: string;
  number: number;
  customer_id: string | null;
  sale_date: string;
  status: "completed" | "voided";
  subtotal: number;
  discount: number;
  total: number;
  cost_total: number;
  payment_method: PaymentMethod | null;
  notes: string | null;
  created_at: string;
}

export interface SaleItem {
  id: string;
  sale_id: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  line_total: number;
}

export interface InventoryMovement {
  id: string;
  product_id: string;
  type: MovementType;
  quantity: number;
  unit_cost: number | null;
  reason: string | null;
  sale_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Transaction {
  id: string;
  org_id: string;
  type: TransactionType;
  amount: number;
  occurred_on: string;
  category_id: string | null;
  description: string | null;
  payment_method: PaymentMethod | null;
  customer_id: string | null;
  sale_id: string | null;
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}
