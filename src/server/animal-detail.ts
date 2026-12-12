import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import type { Alert, Animal, AnimalNote, Attachment, HealthEvent, HealthEventKind, Incident, Inspection, Task } from "@/types/domain";

export const ANIMAL_TABS = [
  { key: "general", label: "General" },
  { key: "history", label: "Historial sanitario" },
  { key: "vaccinations", label: "Vacunaciones" },
  { key: "dewormings", label: "Desparasitaciones" },
  { key: "treatments", label: "Tratamientos" },
  { key: "inspections", label: "Inspecciones" },
  { key: "files", label: "Fotos y documentos" },
  { key: "incidents", label: "Incidentes" },
  { key: "notes", label: "Observaciones" },
] as const;
export type AnimalTab = (typeof ANIMAL_TABS)[number]["key"];

export const TAB_EVENT_KINDS: Partial<Record<AnimalTab, HealthEventKind[]>> = {
  vaccinations: ["vaccination"],
  dewormings: ["deworming"],
  treatments: ["treatment", "vet_control", "exam", "procedure", "other"],
};

export type AnimalWithRefs = Animal & {
  species: { name: string; code: string } | null;
  establishments: { id: string; name: string; locality: string | null; zone: string | null } | null;
};

export async function getAnimal(ctx: OrgContext, id: string): Promise<AnimalWithRefs | null> {
  const { data, error } = await ctx.supabase
    .from("animals")
    .select("*, species(name, code), establishments(id, name, locality, zone)")
    .eq("org_id", ctx.org.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as AnimalWithRefs | null;
}

export async function getAnimalCounts(ctx: OrgContext, id: string) {
  const c = (table: string, extra?: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => {
    let q = base(table);
    if (extra) q = extra(q);
    return Promise.resolve(q).then((r) => r.count ?? 0);
  };
  function base(table: string) {
    return ctx.supabase.from(table).select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("animal_id", id);
  }
  const [vaccinations, dewormings, treatments, inspections, incidents, notes, files] = await Promise.all([
    c("health_events", (q) => q.eq("kind", "vaccination").is("voided_at", null)),
    c("health_events", (q) => q.eq("kind", "deworming").is("voided_at", null)),
    c("health_events", (q) => q.in("kind", TAB_EVENT_KINDS.treatments!).is("voided_at", null)),
    c("inspections", (q) => q.is("voided_at", null)),
    c("incidents"),
    c("animal_notes", (q) => q.is("voided_at", null)),
    c("attachments"),
  ]);
  return { vaccinations, dewormings, treatments, inspections, incidents, notes, files } as Partial<Record<AnimalTab, number>>;
}

export async function getHealthEvents(ctx: OrgContext, animalId: string, kinds?: HealthEventKind[]) {
  let q = ctx.supabase.from("health_events").select("*").eq("org_id", ctx.org.id).eq("animal_id", animalId);
  if (kinds) q = q.in("kind", kinds);
  const { data, error } = await q.order("event_date", { ascending: false }).order("created_at", { ascending: false }).limit(300);
  if (error) throw error;
  return (data ?? []) as HealthEvent[];
}

export async function getInspections(ctx: OrgContext, animalId: string, limit = 100) {
  const { data, error } = await ctx.supabase
    .from("inspections")
    .select("*")
    .eq("org_id", ctx.org.id)
    .eq("animal_id", animalId)
    .order("performed_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as Inspection[];
}

export async function getIncidents(ctx: OrgContext, animalId: string) {
  const { data, error } = await ctx.supabase
    .from("incidents")
    .select("*")
    .eq("org_id", ctx.org.id)
    .eq("animal_id", animalId)
    .order("occurred_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as Incident[];
}

export async function getNotes(ctx: OrgContext, animalId: string) {
  const { data, error } = await ctx.supabase
    .from("animal_notes")
    .select("*")
    .eq("org_id", ctx.org.id)
    .eq("animal_id", animalId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as AnimalNote[];
}

export async function getAttachments(ctx: OrgContext, animalId: string) {
  const { data, error } = await ctx.supabase
    .from("attachments")
    .select("*")
    .eq("org_id", ctx.org.id)
    .eq("animal_id", animalId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as Attachment[];
}

export async function getAnimalAlerts(ctx: OrgContext, animalId: string) {
  const { data } = await ctx.supabase
    .from("alerts")
    .select("*")
    .eq("org_id", ctx.org.id)
    .eq("animal_id", animalId)
    .in("status", ["open", "acknowledged"])
    .limit(20);
  return (data ?? []) as Alert[];
}

export async function getAnimalTasks(ctx: OrgContext, animalId: string) {
  const { data } = await ctx.supabase
    .from("tasks")
    .select("*")
    .eq("org_id", ctx.org.id)
    .eq("animal_id", animalId)
    .eq("status", "pending")
    .order("due_date")
    .limit(20);
  return (data ?? []) as Task[];
}

export type TimelineItem =
  | { type: "event"; date: string; item: HealthEvent }
  | { type: "inspection"; date: string; item: Inspection }
  | { type: "incident"; date: string; item: Incident }
  | { type: "note"; date: string; item: AnimalNote };

/** Historial unificado y cronológico (lo más reciente primero). */
export async function getTimeline(ctx: OrgContext, animalId: string): Promise<TimelineItem[]> {
  const [events, inspections, incidents, notes] = await Promise.all([
    getHealthEvents(ctx, animalId),
    getInspections(ctx, animalId, 200),
    getIncidents(ctx, animalId),
    getNotes(ctx, animalId),
  ]);
  const items: TimelineItem[] = [
    ...events.map((e) => ({ type: "event" as const, date: `${e.event_date}T12:00:00`, item: e })),
    ...inspections.map((i) => ({ type: "inspection" as const, date: i.performed_at, item: i })),
    ...incidents.map((i) => ({ type: "incident" as const, date: i.occurred_at, item: i })),
    ...notes.map((n) => ({ type: "note" as const, date: n.created_at, item: n })),
  ];
  return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
}
