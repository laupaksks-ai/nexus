import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import type { Plan } from "@/types/domain";

/** Planes activos desde la base (precios administrables, no fijados en código). */
export async function getActivePlans(): Promise<Plan[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("plans")
    .select("id, code, name, description, price, currency, billing_interval, trial_days, features, limits, is_default, sort_order")
    .eq("active", true)
    .order("sort_order");
  if (error) {
    console.error("[barber-os] plans", error);
    return [];
  }
  return (data ?? []).map((p) => ({ ...p, price: Number(p.price), features: Array.isArray(p.features) ? (p.features as string[]) : [] })) as Plan[];
}
