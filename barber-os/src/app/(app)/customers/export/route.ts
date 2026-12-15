import { NextResponse } from "next/server";
import { authorize } from "@/lib/auth/session";
import { toCsv } from "@/lib/csv";
import { fail, ForbiddenError } from "@/lib/errors";

/** Exportación de clientes (Ley 25.326: queda registrada en auditoría). */
export async function GET() {
  try {
    const ctx = await authorize("customers:export");
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await ctx.supabase
        .from("customer_stats")
        .select("full_name, phone, email, created_at, marketing_consent, visits, last_visit, next_visit, cancellations, no_shows, total_spent")
        .eq("tenant_id", ctx.tenant.id)
        .is("archived_at", null)
        .order("full_name")
        .range(from, from + 999);
      if (error) throw error;
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const { error: logError } = await ctx.supabase.rpc("log_action", {
      p_tenant: ctx.tenant.id,
      p_action: "customers.export",
      p_entity: "customers",
      p_entity_id: null,
      p_details: { rows: rows.length },
    });
    if (logError) throw logError;
    const header = ["Nombre", "Teléfono", "Correo", "Alta", "Acepta promociones", "Visitas", "Última visita", "Próximo turno", "Cancelaciones", "Ausencias", "Total gastado"];
    const keys = ["full_name", "phone", "email", "created_at", "marketing_consent", "visits", "last_visit", "next_visit", "cancellations", "no_shows", "total_spent"];
    const body = toCsv(header, rows.map((r) => keys.map((k) => (k === "marketing_consent" ? (r[k] ? "sí" : "no") : r[k]))));
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(`﻿${body}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="clientes-${ctx.tenant.slug}-${date}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    const r = fail(e);
    return NextResponse.json({ error: r.error }, { status: e instanceof ForbiddenError ? 403 : 500 });
  }
}
