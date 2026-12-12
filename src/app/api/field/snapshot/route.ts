import { NextResponse } from "next/server";
import { authorize } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { jsonError } from "@/server/http";
import { logEvent } from "@/server/lookups";

/**
 * Copia de trabajo para el modo sin conexión: animales activos de la
 * organización con lo mínimo para identificarlos y registrar en campo.
 * No incluye datos de propietarios ni coordenadas.
 */
export async function GET() {
  try {
    const ctx = await authorize("data:read");
    const org = ctx.org.id;
    const sb = ctx.supabase;
    const [animals, species, establishments, inspections, incidents, tasks, events] = await Promise.all([
      sb
        .from("animals")
        .select("id, code, name, species_id, breed, sex, birth_date, color, markings, tag_number, microchip, establishment_id, health_status, qr_token")
        .eq("org_id", org)
        .is("archived_at", null)
        .order("code")
        .limit(5000),
      sb.from("species").select("id, name").eq("org_id", org).eq("active", true).order("name"),
      sb.from("establishments").select("id, name, zone").eq("org_id", org).eq("active", true).order("name"),
      sb.from("inspections").select("animal_id, performed_at, body_condition, general_state").eq("org_id", org).is("voided_at", null).not("animal_id", "is", null).order("performed_at", { ascending: false }).limit(10000),
      sb.from("incidents").select("animal_id").eq("org_id", org).in("status", ["open", "monitoring"]).not("animal_id", "is", null).limit(10000),
      sb.from("tasks").select("animal_id, title, due_date").eq("org_id", org).eq("status", "pending").not("animal_id", "is", null).order("due_date").limit(10000),
      sb.from("health_events").select("animal_id, kind, event_date, product").eq("org_id", org).is("voided_at", null).order("event_date", { ascending: false }).limit(10000),
    ]);
    for (const r of [animals, species, establishments, inspections, incidents, tasks, events]) if (r.error) throw r.error;

    const speciesName = new Map((species.data ?? []).map((s) => [s.id, s.name]));
    const estName = new Map((establishments.data ?? []).map((e) => [e.id, e.name]));
    const lastInsp = new Map<string, { performed_at: string; body_condition: number | null; general_state: string | null }>();
    for (const i of inspections.data ?? []) if (i.animal_id && !lastInsp.has(i.animal_id)) lastInsp.set(i.animal_id, { performed_at: i.performed_at, body_condition: i.body_condition, general_state: i.general_state });
    const openInc = new Map<string, number>();
    for (const i of incidents.data ?? []) if (i.animal_id) openInc.set(i.animal_id, (openInc.get(i.animal_id) ?? 0) + 1);
    const pend = new Map<string, { title: string; due_date: string }[]>();
    for (const t of tasks.data ?? []) {
      if (!t.animal_id) continue;
      const list = pend.get(t.animal_id) ?? [];
      if (list.length < 5) list.push({ title: t.title, due_date: t.due_date });
      pend.set(t.animal_id, list);
    }
    const evs = new Map<string, { kind: string; event_date: string; product: string | null }[]>();
    for (const e of events.data ?? []) {
      const list = evs.get(e.animal_id) ?? [];
      if (list.length < 5) list.push({ kind: e.kind, event_date: e.event_date, product: e.product });
      evs.set(e.animal_id, list);
    }

    const out = (animals.data ?? []).map((a) => ({
      ...a,
      species_name: speciesName.get(a.species_id) ?? "—",
      establishment_name: a.establishment_id ? (estName.get(a.establishment_id) ?? null) : null,
      last_inspection: lastInsp.get(a.id) ?? null,
      open_incidents: openInc.get(a.id) ?? 0,
      pending_tasks: pend.get(a.id) ?? [],
      recent_events: evs.get(a.id) ?? [],
    }));

    await logEvent(ctx, "offline.snapshot", "organization", org, { animals: out.length });
    return NextResponse.json(
      {
        snapshot: {
          org_id: org,
          org_name: ctx.org.name,
          synced_at: new Date().toISOString(),
          species: species.data ?? [],
          establishments: establishments.data ?? [],
          can_write: can(ctx.role, "records:create"),
        },
        animals: out,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return jsonError(e);
  }
}
