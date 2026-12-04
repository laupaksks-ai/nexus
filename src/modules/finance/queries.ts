import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import type { Category, Transaction } from "@/types/domain";

export const PAGE_SIZE = 25;

export interface TransactionFilters {
  from?: string;
  to?: string;
  type?: "income" | "expense";
  category?: string;
  q?: string;
  page: number;
}

export type TransactionRow = Transaction & {
  categories: { name: string } | null;
  customers: { name: string } | null;
};

function applyFilters<T extends { gte: (c: string, v: string) => T; lte: (c: string, v: string) => T; eq: (c: string, v: string) => T; ilike: (c: string, v: string) => T }>(
  q: T,
  f: Omit<TransactionFilters, "page">,
): T {
  let query = q;
  if (f.from) query = query.gte("occurred_on", f.from);
  if (f.to) query = query.lte("occurred_on", f.to);
  if (f.type) query = query.eq("type", f.type);
  if (f.category) query = query.eq("category_id", f.category);
  if (f.q) query = query.ilike("description", `%${f.q.replace(/[%_\\]/g, "\\$&")}%`);
  return query;
}

export async function listTransactions(ctx: OrgContext, f: TransactionFilters) {
  const from = (f.page - 1) * PAGE_SIZE;
  const base = ctx.supabase
    .from("transactions")
    .select("id, org_id, type, amount, occurred_on, category_id, description, payment_method, customer_id, sale_id, created_at, categories(name), customers(name)", {
      count: "exact",
    })
    .eq("org_id", ctx.org.id);
  const { data, count, error } = await applyFilters(base, f)
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .range(from, from + PAGE_SIZE - 1);
  if (error) throw error;
  return {
    rows: (data ?? []).map((r) => ({ ...r, amount: Number(r.amount) })) as unknown as TransactionRow[],
    total: count ?? 0,
  };
}

/** Totals for the filtered set (independent of pagination). */
export async function transactionTotals(ctx: OrgContext, f: Omit<TransactionFilters, "page">) {
  const totals = { income: 0, expense: 0 };
  const PAGE = 1000;
  for (let offset = 0; offset < 100_000; offset += PAGE) {
    const base = ctx.supabase.from("transactions").select("type, amount").eq("org_id", ctx.org.id);
    const { data, error } = await applyFilters(base, f).order("id").range(offset, offset + PAGE - 1);
    if (error) throw error;
    for (const r of data ?? []) totals[r.type as "income" | "expense"] += Number(r.amount);
    if (!data || data.length < PAGE) break;
  }
  return totals;
}

export async function listCategories(ctx: OrgContext, kind?: Category["kind"]) {
  let q = ctx.supabase.from("categories").select("id, org_id, name, kind, color, is_system").eq("org_id", ctx.org.id);
  if (kind) q = q.eq("kind", kind);
  const { data, error } = await q.order("name");
  if (error) throw error;
  return (data ?? []) as Category[];
}
