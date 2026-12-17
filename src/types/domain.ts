/**
 * Tipos de dominio que reflejan el esquema de Postgres (supabase/migrations).
 * Los importes llegan de PostgREST como number (numeric → JSON number).
 */
import type { Role } from "@/lib/auth/permissions";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  legal_name: string | null;
  tax_id: string | null;
  address: string | null;
  phone: string | null;
  timezone: string;
  currency: string;
  receipt_footer: string | null;
  allow_negative_stock: boolean;
  expiry_warning_days: number;
  no_movement_days: number;
  credit_due_days: number;
  expense_alert_amount: number | null;
  cash_diff_tolerance: number;
  notify_kinds: string[];
  created_at: string;
}

export type ProductUnit = "unit" | "kg" | "l";
export type PaymentKind = "cash" | "transfer" | "card" | "account" | "other";

export interface Category {
  id: string;
  name: string;
  color: string | null;
}

export interface Supplier {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  tax_id: string | null;
  notes: string | null;
  active: boolean;
}

export interface PaymentMethod {
  id: string;
  name: string;
  kind: PaymentKind;
  active: boolean;
  sort_order: number;
}

export interface Product {
  id: string;
  code: string;
  barcode: string | null;
  name: string;
  category_id: string | null;
  brand: string | null;
  description: string | null;
  image_url: string | null;
  unit: ProductUnit;
  cost_price: number;
  sale_price: number;
  margin_pct: number | null;
  stock: number;
  min_stock: number;
  supplier_id: string | null;
  tracks_expiry: boolean;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type StockMovementType =
  | "entry"
  | "purchase"
  | "sale"
  | "sale_cancel"
  | "return"
  | "supplier_return"
  | "adjustment"
  | "count"
  | "loss"
  | "breakage"
  | "expired";

export interface StockMovement {
  id: number;
  product_id: string;
  type: StockMovementType;
  quantity: number;
  stock_after: number;
  unit_cost: number | null;
  reference_type: "sale" | "purchase" | "manual" | null;
  reference_id: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: string;
}

export interface CashSession {
  id: string;
  register_id: string;
  number: number;
  status: "open" | "closed";
  opened_by: string | null;
  opened_at: string;
  opening_amount: number;
  opening_notes: string | null;
  closed_by: string | null;
  closed_at: string | null;
  expected_cash: number | null;
  counted_cash: number | null;
  difference: number | null;
  closing_notes: string | null;
  summary: CashSummary | null;
}

export interface CashSummary {
  cash: Record<string, number>;
  payments: { method: string; kind: PaymentKind; total: number; count: number }[];
  sales_count: number;
  sales_total: number;
  cancelled_count: number;
}

export type CashMovementType = "opening" | "sale" | "sale_cancel" | "income" | "expense" | "withdrawal" | "deposit" | "credit_payment" | "supplier_payment";

export interface CashMovement {
  id: number;
  type: CashMovementType;
  amount: number;
  description: string | null;
  reference_type: string | null;
  reference_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Sale {
  id: string;
  number: number;
  status: "completed" | "cancelled";
  cash_session_id: string;
  customer_id: string | null;
  subtotal: number;
  discount_total: number;
  total: number;
  cost_total: number;
  gross_profit: number;
  paid_total: number;
  change_amount: number;
  items_count: number;
  notes: string | null;
  local_date: string;
  created_by: string | null;
  created_at: string;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

export interface SaleItem {
  id: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
  discount: number;
  line_total: number;
  position: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  document: string | null;
  address: string | null;
  notes: string | null;
  credit_limit: number | null;
  due_days: number | null;
  balance: number;
  active: boolean;
}

export interface NotificationRow {
  id: string;
  kind: "low_stock" | "out_of_stock" | "expiring" | "expired" | "cash_difference" | "overdue_credit" | "high_expense" | "no_movement";
  severity: "critical" | "warning" | "info";
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: string | null;
  created_at: string;
  read_at: string | null;
}

export interface Member {
  user_id: string;
  role: Role;
  active: boolean;
  full_name: string | null;
  email: string | null;
}

/** Resultado de public.sales_report(). */
export interface SalesReport {
  from: string;
  to: string;
  sales_total: number;
  sales_count: number;
  avg_ticket: number;
  cost_total: number;
  gross_profit: number;
  discount_total: number;
  items_sold: number;
  cancelled_count: number;
  income_total: number;
  expense_total: number;
  operating_expense_total: number;
  by_day: { date: string; total: number; count: number; profit: number }[];
  by_hour: { hour: number; total: number; count: number }[];
  by_weekday: { dow: number; total: number; count: number }[];
  by_method: { name: string; kind: PaymentKind; total: number; count: number }[];
  by_category: { name: string; total: number; profit: number }[];
  top_products: { id: string; name: string; quantity: number; total: number; profit: number }[];
  expenses_by_category: { name: string; total: number }[];
}

/** Resultado de public.inventory_overview(). */
export interface InventoryOverview {
  today: string;
  expiry_warning_days: number;
  no_movement_days: number;
  active_products: number;
  low_stock_count: number;
  out_of_stock_count: number;
  stock_units: number;
  stock_value_sale: number;
  stock_value_cost: number | null;
  low_stock: { id: string; name: string; code: string; unit: ProductUnit; stock: number; min_stock: number; tracks_expiry: boolean; supplier: string | null }[];
  expiring: { lot_id: string; id: string; name: string; unit: ProductUnit; lot_code: string | null; expires_on: string; quantity: number; days_left: number }[];
  no_movement: { id: string; name: string; unit: ProductUnit; stock: number; last_sale: string | null }[];
}
