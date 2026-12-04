import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Plan } from "@/types/domain";

/** Public plan catalogue (readable by anon through RLS: plans.is_public). */
export async function publicPlans(): Promise<Plan[]> {
  const supabase = await createClient(); // reads cookies → dynamic render
  try {
    const { data, error } = await supabase.from("plans").select("*").order("sort_order");
    if (error) throw error;
    return (data ?? []).map((p) => ({ ...p, price_monthly_ars: Number(p.price_monthly_ars) })) as Plan[];
  } catch (e) {
    console.error("[plans] could not load public plans", e);
    return [];
  }
}
