import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { FOLLOW_UP_STATUSES } from "@/lib/labels";
import { orIlike, searchTerm } from "@/lib/search";
import type { Animal, HealthStatus } from "@/types/domain";

export interface AnimalFilters {
  q: string;
  species: string;
  status: string; // HealthStatus | "follow_up" | ""
  establishment: string;
  archived: boolean;
  sort: "code" | "name" | "updated";
}

export const ANIMAL_LIST_COLUMNS =
  "id, code, name, species_id, breed, sex, birth_date, birth_date_estimated, color, tag_number, microchip, establishment_id, location_detail, health_status, owner_name, photo_path, archived_at, updated_at, created_at, species(name), establishments(name)";

export type AnimalListRow = Pick<
  Animal,
  | "id"
  | "code"
  | "name"
  | "species_id"
  | "breed"
  | "sex"
  | "birth_date"
  | "birth_date_estimated"
  | "color"
  | "tag_number"
  | "microchip"
  | "establishment_id"
  | "location_detail"
  | "health_status"
  | "owner_name"
  | "photo_path"
  | "archived_at"
  | "updated_at"
  | "created_at"
> & { species: { name: string } | null; establishments: { name: string } | null };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAnimalFilters(sp: Record<string, string | string[] | undefined>): AnimalFilters {
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const sort = str("sort");
  return {
    q: searchTerm(str("q")),
    species: UUID_RE.test(str("species")) ? str("species") : "",
    status: str("status"),
    establishment: UUID_RE.test(str("establishment")) || str("establishment") === "none" ? str("establishment") : "",
    archived: str("archived") === "1",
    sort: sort === "name" || sort === "updated" ? sort : "code",
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters<Q extends { eq: any; in: any; is: any; not: any; or: any }>(query: Q, f: AnimalFilters): Q {
  let q = query;
  q = f.archived ? q.not("archived_at", "is", null) : q.is("archived_at", null);
  if (f.species) q = q.eq("species_id", f.species);
  if (f.establishment === "none") q = q.is("establishment_id", null);
  else if (f.establishment) q = q.eq("establishment_id", f.establishment);
  if (f.status === "follow_up") q = q.in("health_status", FOLLOW_UP_STATUSES);
  else if (f.status) q = q.eq("health_status", f.status as HealthStatus);
  if (f.q) q = q.or(orIlike(["name", "code", "tag_number", "microchip", "breed", "color", "owner_name", "markings"], f.q));
  return q;
}

export async function listAnimals(ctx: OrgContext, f: AnimalFilters, page: number, pageSize: number) {
  let query = ctx.supabase.from("animals").select(ANIMAL_LIST_COLUMNS, { count: "exact" }).eq("org_id", ctx.org.id);
  query = applyFilters(query, f);
  const order = f.sort === "name" ? "name" : f.sort === "updated" ? "updated_at" : "code";
  const { data, count, error } = await query
    .order(order, { ascending: f.sort !== "updated", nullsFirst: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (error) throw error;
  return { rows: (data ?? []) as unknown as AnimalListRow[], total: count ?? 0 };
}

/** Todas las filas que cumplen el filtro (para exportar), con tope de seguridad. */
export async function exportAnimals(ctx: OrgContext, f: AnimalFilters, max = 20000) {
  const out: AnimalListRow[] = [];
  for (let from = 0; from < max; from += 1000) {
    let query = ctx.supabase.from("animals").select(ANIMAL_LIST_COLUMNS).eq("org_id", ctx.org.id);
    query = applyFilters(query, f);
    const { data, error } = await query.order("code").range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as unknown as AnimalListRow[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export interface DuplicateCandidate {
  id: string;
  code: string;
  name: string | null;
  tag_number: string | null;
  microchip: string | null;
  reason: string;
  archived: boolean;
}

/**
 * Detección de posibles duplicados: coincidencia exacta de caravana o microchip
 * (bloqueante en la base) y nombre + especie + establecimiento (advertencia).
 */
export async function findDuplicates(
  ctx: OrgContext,
  input: { name?: string | null; tag_number?: string | null; microchip?: string | null; species_id?: string | null; establishment_id?: string | null },
  excludeId?: string,
): Promise<DuplicateCandidate[]> {
  const found = new Map<string, DuplicateCandidate>();
  const add = (rows: { id: string; code: string; name: string | null; tag_number: string | null; microchip: string | null; archived_at: string | null }[] | null, reason: string) => {
    for (const r of rows ?? []) {
      if (r.id === excludeId || found.has(r.id)) continue;
      found.set(r.id, { id: r.id, code: r.code, name: r.name, tag_number: r.tag_number, microchip: r.microchip, reason, archived: Boolean(r.archived_at) });
    }
  };
  const cols = "id, code, name, tag_number, microchip, archived_at";
  const tag = searchTerm(input.tag_number ?? "", 60);
  const chip = (input.microchip ?? "").replace(/[^0-9A-Za-z]/g, "");
  const name = searchTerm(input.name ?? "", 120);
  const tasks: Promise<void>[] = [];
  if (tag) tasks.push(Promise.resolve(ctx.supabase.from("animals").select(cols).eq("org_id", ctx.org.id).ilike("tag_number", tag).limit(3)).then(({ data }) => add(data, "Misma caravana / identificación")));
  if (chip.length >= 6) tasks.push(Promise.resolve(ctx.supabase.from("animals").select(cols).eq("org_id", ctx.org.id).ilike("microchip", chip).limit(3)).then(({ data }) => add(data, "Mismo microchip")));
  if (name.length >= 2 && input.species_id) {
    let q = ctx.supabase.from("animals").select(cols).eq("org_id", ctx.org.id).eq("species_id", input.species_id).ilike("name", name);
    if (input.establishment_id) q = q.eq("establishment_id", input.establishment_id);
    tasks.push(Promise.resolve(q.limit(3)).then(({ data }) => add(data, "Mismo nombre y especie" + (input.establishment_id ? " en el mismo establecimiento" : ""))));
  }
  await Promise.all(tasks);
  return [...found.values()];
}

/** Animal en el formato del selector de campo (null si no existe o está de baja). */
export async function getAnimalOption(ctx: OrgContext, id: string | null | undefined) {
  if (!id || !UUID_RE.test(id)) return null;
  const { data } = await ctx.supabase
    .from("animals")
    .select("id, code, name, species_id, establishment_id, tag_number, health_status, species(name)")
    .eq("org_id", ctx.org.id)
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (!data) return null;
  const { species, ...a } = data as unknown as {
    id: string;
    code: string;
    name: string | null;
    species_id: string;
    establishment_id: string | null;
    tag_number: string | null;
    health_status: string;
    species: { name: string } | null;
  };
  return { ...a, species_name: species?.name ?? "" };
}
