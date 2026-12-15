import { isPast } from "@/lib/dates";

export type WarrantyTone = "success" | "warning" | "destructive" | "outline";

/** Estado visible de una garantía: el vencimiento se calcula en el momento. */
export function warrantyState(w: { status: string; ends_at: string }): { label: string; tone: WarrantyTone; active: boolean } {
  if (w.status === "voided") return { label: "Anulada", tone: "destructive", active: false };
  if (isPast(w.ends_at)) return { label: "Vencida", tone: "outline", active: false };
  if (w.status === "claimed") return { label: "Con reclamo", tone: "warning", active: true };
  return { label: "Vigente", tone: "success", active: true };
}
