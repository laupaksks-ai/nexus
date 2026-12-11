import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { authorize } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { jsonError } from "@/server/http";
import { logEvent } from "@/server/lookups";

export const maxDuration = 120;

/** Tablas de la organización incluidas en el respaldo (todas filtradas por org_id y RLS). */
const TABLES = [
  "species",
  "establishments",
  "animals",
  "health_events",
  "inspections",
  "animal_notes",
  "incidents",
  "incident_updates",
  "attachments",
  "protocols",
  "tasks",
  "alert_rules",
  "alerts",
  "ai_analyses",
  "audit_logs",
] as const;

const PAGE = 1000;

/**
 * Respaldo completo de la organización en JSON: registros, historial y
 * auditoría. Los archivos adjuntos se listan con su ruta en Storage (no se
 * incluyen los binarios). Queda registrado en la auditoría con su huella SHA-256.
 */
export async function GET() {
  try {
    const ctx = await authorize("data:export");
    const data: Record<string, unknown[]> = {};
    for (const table of TABLES) {
      const rows: unknown[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data: page, error } = await ctx.supabase.from(table).select("*").eq("org_id", ctx.org.id).order("id").range(from, from + PAGE - 1);
        if (error) throw error;
        rows.push(...(page ?? []));
        if (!page || page.length < PAGE) break;
      }
      data[table] = rows;
    }
    const { data: members, error } = await ctx.supabase.from("memberships").select("user_id, role, created_at").eq("org_id", ctx.org.id);
    if (error) throw error;

    const payload = {
      format: "vetguard-backup",
      version: 1,
      exported_at: new Date().toISOString(),
      exported_by: ctx.user.id,
      organization: { id: ctx.org.id, name: ctx.org.name, is_demo: ctx.org.is_demo },
      counts: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length])),
      memberships: members ?? [],
      data,
    };
    const json = JSON.stringify(payload);
    const sha256 = createHash("sha256").update(json).digest("hex");
    await logEvent(ctx, "backup.exported", "organization", ctx.org.id, { sha256, counts: payload.counts });
    const name = `vetguard-respaldo-${ctx.org.name.replace(/[^\w-]+/g, "_").slice(0, 40)}-${todayIn(ctx.org.timezone)}.json`;
    return new NextResponse(json, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
        "X-Content-SHA256": sha256,
      },
    });
  } catch (e) {
    return jsonError(e);
  }
}
