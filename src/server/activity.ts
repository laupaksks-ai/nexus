import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { formatNumber } from "@/lib/format";

export interface ActivityItem {
  id: string;
  text: string;
  at: string;
  amount: number | null;
}

/** Recent sales and manual transactions (visible to every member). */
export async function getRecentActivity(ctx: OrgContext, limit = 8): Promise<ActivityItem[]> {
  const { supabase, org } = ctx;
  const [{ data: sales }, { data: txs }, { data: moves }] = await Promise.all([
    supabase
      .from("sales")
      .select("id, number, total, status, created_at, customers(name)")
      .eq("org_id", org.id)
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase
      .from("transactions")
      .select("id, type, amount, description, created_at")
      .eq("org_id", org.id)
      .is("sale_id", null)
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase
      .from("inventory_movements")
      .select("id, type, quantity, created_at, products(name)")
      .eq("org_id", org.id)
      .in("type", ["purchase", "adjustment_in", "adjustment_out", "return"])
      .order("created_at", { ascending: false })
      .limit(limit),
  ]);

  const items: ActivityItem[] = [
    ...(sales ?? []).map((s) => {
      const customer = (s.customers as unknown as { name: string } | null)?.name;
      return {
        id: `sale-${s.id}`,
        text: `${s.status === "voided" ? "Venta anulada" : "Venta"} #${s.number}${customer ? ` · ${customer}` : ""}`,
        at: s.created_at,
        amount: Number(s.total),
      };
    }),
    ...(txs ?? []).map((t) => ({
      id: `tx-${t.id}`,
      text: `${t.type === "income" ? "Ingreso" : "Gasto"}${t.description ? ` · ${t.description}` : ""}`,
      at: t.created_at,
      amount: t.type === "expense" ? -Number(t.amount) : Number(t.amount),
    })),
    ...(moves ?? []).map((m) => ({
      id: `mv-${m.id}`,
      text: `${m.type === "purchase" ? "Compra de stock" : "Ajuste de stock"} · ${(m.products as unknown as { name: string } | null)?.name ?? "Producto"} (${formatNumber(Number(m.quantity))} u.)`,
      at: m.created_at,
      amount: null,
    })),
  ];
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
