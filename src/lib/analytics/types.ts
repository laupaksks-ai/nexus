/** Minimal row shapes consumed by the analytics engine. */

export interface TxRow {
  id?: string;
  type: "income" | "expense";
  amount: number;
  occurred_on: string;
  category_id: string | null;
  customer_id?: string | null;
  sale_id?: string | null;
}

export interface SaleRow {
  id: string;
  customer_id: string | null;
  sale_date: string;
  status: "completed" | "voided";
  total: number;
  cost_total: number;
}

export interface SaleItemRow {
  sale_id: string;
  product_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  unit_cost: number;
}

export interface ProductRow {
  id: string;
  name: string;
  sku?: string | null;
  unit_cost: number;
  sale_price: number;
  stock: number;
  min_stock: number;
  active: boolean;
}

export interface CustomerRow {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  status?: string;
  created_at: string;
}

export interface CategoryRow {
  id: string;
  name: string;
  kind: string;
}

export interface BusinessDataset {
  today: string;
  currency: string;
  transactions: TxRow[];
  sales: SaleRow[];
  saleItems: SaleItemRow[];
  products: ProductRow[];
  customers: CustomerRow[];
  categories: CategoryRow[];
}
