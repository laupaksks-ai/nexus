import "server-only";
import type { OrgContext } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { BIOSECURITY_CHECKLIST, checklistScore } from "@/lib/biosecurity";
import { detectRedFlags } from "@/lib/clinical";
import { AppError } from "@/lib/errors";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  ageLabel,
  BEHAVIOR,
  ESTABLISHMENT_KIND,
  FEEDING,
  GENERAL_STATE,
  HEALTH_EVENT_KIND,
  HEALTH_STATUS,
  INCIDENT_STATUS,
  INSPECTION_KIND,
  SEVERITY,
  SEX_LABELS,
  TASK_KIND,
  URGENCY,
} from "@/lib/labels";
import type { AnalysisData } from "@/modules/intelligence/analysis-view";
import { getAnimal, getHealthEvents, getIncidents, getInspections, getNotes } from "@/server/animal-detail";
import { getMembers, memberName } from "@/server/lookups";
import type { Block, ReportModel, ReportSection } from "@/server/reports/model";
import type { HealthEvent, HealthEventKind, Incident, IncidentStatus, IncidentUpdate, Inspection, Member, Severity, TaskKind, Urgency } from "@/types/domain";

export interface ReportParams {
  id?: string | null;
  from?: string | null;
  to?: string | null;
  establishment?: string | null;
}

const AI_DISCLAIMER =
  "El análisis de VETGUARD Intelligence es una orientación generada por IA. No constituye un diagnóstico veterinario ni indica medicamentos o dosis. Las decisiones clínicas corresponden a un profesional veterinario.";
const GENERAL_DISCLAIMER = "Informe generado a partir de los registros de la organización. Los registros anulados se indican como tales y no se eliminan.";

const d = (v: string | null | undefined) => (v ? formatDate(v.slice(0, 10)) : "—");
const need = (v: string | null | undefined) => {
  if (!v) throw new AppError("Falta el identificador del registro.", 400);
  return v;
};

function eventRows(events: HealthEvent[], members: Member[]) {
  return events.map((e) => [
    d(e.event_date),
    HEALTH_EVENT_KIND[e.kind],
    [e.product, e.dose, e.route, e.batch ? `lote ${e.batch}` : ""].filter(Boolean).join(" · "),
    e.prescribed_by ?? e.administered_by ?? memberName(members, e.created_by),
    e.voided_at ? `ANULADO: ${e.void_reason ?? ""}` : (e.notes ?? (e.next_due_date ? `Próxima: ${d(e.next_due_date)}` : "")),
  ]);
}

function inspectionBlocks(i: Inspection): Block[] {
  const blocks: Block[] = [
    {
      type: "kv",
      columns: 4,
      items: [
        ["Estado general", i.general_state ? GENERAL_STATE[i.general_state].label : "—"],
        ["Condición corporal", i.body_condition != null ? `${i.body_condition} / 5` : "—"],
        ["Temperatura", i.temperature_c != null ? `${i.temperature_c} °C` : "—"],
        ["Comportamiento", i.behavior ? BEHAVIOR[i.behavior] : "—"],
        ["Alimentación", i.feeding ? FEEDING[i.feeding] : "—"],
        ["Seguimiento", i.follow_up_required ? `Sí${i.follow_up_date ? ` · ${d(i.follow_up_date)}` : ""}` : "No"],
      ],
    },
  ];
  if (i.clinical_signs.length) blocks.push({ type: "chips", items: i.clinical_signs });
  for (const [k, v] of [
    ["Lesiones", i.lesions],
    ["Observaciones", i.observations],
    ["Acciones realizadas", i.actions_taken],
  ] as const)
    if (v) blocks.push({ type: "text", text: `${k}: ${v}` });
  return blocks;
}

// --- 1. Ficha sanitaria del animal ------------------------------------------------------
async function animalReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const id = need(p.id);
  const a = await getAnimal(ctx, id);
  if (!a) throw new AppError("Animal no encontrado.", 404);
  const [events, inspections, incidents, notes, members] = await Promise.all([getHealthEvents(ctx, id), getInspections(ctx, id, 30), getIncidents(ctx, id), getNotes(ctx, id), getMembers(ctx)]);
  const label = a.name ? `${a.name} (${a.code})` : a.code;
  const sections: ReportSection[] = [
    {
      title: "Identificación",
      blocks: [
        {
          type: "kv",
          items: [
            ["Identificador", a.code],
            ["Nombre", a.name ?? "—"],
            ["Especie", a.species?.name ?? "—"],
            ["Raza", a.breed ?? "—"],
            ["Sexo", SEX_LABELS[a.sex]],
            ["Edad", ageLabel(a.birth_date, a.birth_date_estimated)],
            ["Nacimiento", d(a.birth_date)],
            ["Pelaje / color", a.color ?? "—"],
            ["Caravana", a.tag_number ?? "—"],
            ["Microchip", a.microchip ?? "—"],
            ["Establecimiento", a.establishments?.name ?? "—"],
            ["Ubicación", [a.establishments?.locality, a.location_detail].filter(Boolean).join(" · ") || "—"],
            ["Estado sanitario", HEALTH_STATUS[a.health_status].label],
            ["Responsable", memberName(members, a.responsible_id)],
            ...(can(ctx.role, "records:create") ? ([["Propietario / tenedor", a.owner_name ?? "—"]] as [string, string][]) : []),
          ],
        },
        ...(a.markings ? [{ type: "text", text: `Señas particulares: ${a.markings}` } as Block] : []),
        ...(a.archived_at ? [{ type: "notice", tone: "warning", title: "Animal dado de baja", text: `${d(a.archived_at)} — ${a.archived_reason ?? ""}` } as Block] : []),
      ],
    },
    {
      title: "Vacunaciones y desparasitaciones",
      blocks: [
        {
          type: "table",
          head: ["Fecha", "Tipo", "Producto / lote", "Profesional / aplicó", "Notas"],
          widths: [1.1, 1.3, 2.4, 1.8, 2],
          rows: eventRows(
            events.filter((e) => e.kind === "vaccination" || e.kind === "deworming"),
            members,
          ),
        },
      ],
    },
    {
      title: "Tratamientos, controles y procedimientos",
      blocks: [
        {
          type: "table",
          head: ["Fecha", "Tipo", "Detalle", "Indicado por", "Notas"],
          widths: [1.1, 1.3, 2.4, 1.8, 2],
          rows: eventRows(
            events.filter((e) => e.kind !== "vaccination" && e.kind !== "deworming"),
            members,
          ),
        },
      ],
    },
    {
      title: "Inspecciones (últimas 30)",
      blocks: [
        {
          type: "table",
          head: ["Fecha", "Estado", "CC", "T°", "Signos / observaciones", "Inspector"],
          widths: [1.2, 1, 0.5, 0.6, 3.5, 1.4],
          rows: inspections.map((i) => [
            formatDateTime(i.performed_at, ctx.org.timezone),
            i.voided_at ? "ANULADA" : i.general_state ? GENERAL_STATE[i.general_state].label : "—",
            i.body_condition != null ? String(i.body_condition) : "",
            i.temperature_c != null ? String(i.temperature_c) : "",
            [i.clinical_signs.join(", "), i.observations].filter(Boolean).join(" — "),
            memberName(members, i.inspector_id),
          ]),
        },
      ],
    },
    {
      title: "Casos",
      blocks: [
        {
          type: "table",
          head: ["Fecha", "Código", "Caso", "Severidad", "Estado"],
          widths: [1.1, 1, 3.5, 1, 1.2],
          rows: incidents.map((c) => [d(c.occurred_at), c.code, c.title, SEVERITY[c.severity].label, INCIDENT_STATUS[c.status].label]),
        },
      ],
    },
    {
      title: "Observaciones registradas",
      blocks: [
        {
          type: "table",
          head: ["Fecha", "Observación", "Autor"],
          widths: [1.3, 5, 1.6],
          rows: notes.map((n) => [formatDateTime(n.created_at, ctx.org.timezone), `${n.is_concern ? "[Preocupante] " : ""}${n.voided_at ? "[Anulada] " : ""}${n.body}`, memberName(members, n.author_id)]),
        },
      ],
    },
  ];
  return { type: "animal", title: "Ficha sanitaria", subtitle: label, entityId: id, sections, disclaimer: GENERAL_DISCLAIMER };
}

// --- 2. Inspección -----------------------------------------------------------------------
async function inspectionReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const id = need(p.id);
  const { data } = await ctx.supabase.from("inspections").select("*, animals(code, name), establishments(name, locality), species(name)").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (!data) throw new AppError("Inspección no encontrada.", 404);
  const i = data as Inspection & { animals: { code: string; name: string | null } | null; establishments: { name: string; locality: string | null } | null; species: { name: string } | null };
  const members = await getMembers(ctx);
  const subject = i.animals ? (i.animals.name ? `${i.animals.name} (${i.animals.code})` : i.animals.code) : (i.group_label ?? (i.kind === "biosecurity" ? "Establecimiento" : "Grupo"));
  const flags = detectRedFlags(`${i.observations ?? ""}\n${i.lesions ?? ""}`, i.clinical_signs, i.temperature_c);
  const sections: ReportSection[] = [
    {
      title: "Datos de la inspección",
      blocks: [
        {
          type: "kv",
          items: [
            ["Tipo", INSPECTION_KIND[i.kind]],
            ["Fecha y hora", formatDateTime(i.performed_at, ctx.org.timezone)],
            ["Inspector", memberName(members, i.inspector_id)],
            ["Animal / grupo", subject],
            ["Especie", i.species?.name ?? "—"],
            ["Cantidad", i.group_size != null ? String(i.group_size) : i.animal_id ? "1" : "—"],
            ["Establecimiento", i.establishments?.name ?? "—"],
            ["Localidad", i.establishments?.locality ?? "—"],
            ["Ubicación GPS", i.latitude != null ? "Registrada (reservada)" : "No registrada"],
          ],
        },
        ...(i.voided_at ? [{ type: "notice", tone: "warning", title: "Inspección anulada", text: `${formatDateTime(i.voided_at, ctx.org.timezone)} — ${i.void_reason ?? ""}` } as Block] : []),
      ],
    },
  ];
  if (i.kind !== "biosecurity") sections.push({ title: "Hallazgos", blocks: inspectionBlocks(i) });
  if (flags.length)
    sections.push({ title: "Signos de alarma registrados", blocks: [{ type: "notice", tone: "danger", title: "Priorizar evaluación veterinaria", text: flags.map((f) => `${f.label}: ${f.reason}`).join(" ") }] });
  const score = checklistScore(i.checklist);
  if (score.applicable) {
    sections.push({
      title: `Lista de verificación de bioseguridad — ${score.pct}% de cumplimiento`,
      blocks: BIOSECURITY_CHECKLIST.map(
        (sec) =>
          ({
            type: "table",
            head: [sec.title, "Resultado"],
            widths: [5, 1.2],
            rows: sec.items.map((it) => {
              const v = i.checklist[it.key];
              return [it.label, v === "ok" ? "Cumple" : v === "fail" ? "No cumple" : v === "na" ? "No aplica" : "—"];
            }),
          }) as Block,
      ),
    });
    if (i.observations) sections.push({ title: "Observaciones", blocks: [{ type: "text", text: i.observations }] });
  }
  return { type: "inspection", title: i.kind === "biosecurity" ? "Relevamiento de bioseguridad" : "Informe de inspección", subtitle: subject, entityId: id, sections, disclaimer: GENERAL_DISCLAIMER };
}

// --- 3. Caso ------------------------------------------------------------------------------
async function incidentReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const id = need(p.id);
  const { data } = await ctx.supabase.from("incidents").select("*, animals(code, name), establishments(name, locality), species(name)").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (!data) throw new AppError("Caso no encontrado.", 404);
  const c = data as Incident & { animals: { code: string; name: string | null } | null; establishments: { name: string; locality: string | null } | null; species: { name: string } | null };
  const [members, upd] = await Promise.all([getMembers(ctx), ctx.supabase.from("incident_updates").select("*").eq("org_id", ctx.org.id).eq("incident_id", id).order("created_at")]);
  const updates = (upd.data ?? []) as IncidentUpdate[];
  const sections: ReportSection[] = [
    {
      title: "Datos del caso",
      blocks: [
        {
          type: "kv",
          items: [
            ["Código", c.code],
            ["Fecha", formatDateTime(c.occurred_at, ctx.org.timezone)],
            ["Estado", INCIDENT_STATUS[c.status].label],
            ["Severidad", SEVERITY[c.severity].label],
            ["Animal / grupo", c.animals ? (c.animals.name ?? c.animals.code) : `Grupo de ${c.affected_count} animales`],
            ["Especie", c.species?.name ?? "—"],
            ["Establecimiento", c.establishments?.name ?? "—"],
            ["Responsable", memberName(members, c.assigned_to)],
            ["Registrado por", memberName(members, c.created_by)],
            ["Sospecha de brote", c.suspected_outbreak ? "Sí" : "No"],
            ["Posible zoonosis", c.zoonotic_suspicion ? "Sí" : "No"],
            ["Veterinario notificado", c.vet_notified ? `Sí${c.vet_name ? ` — ${c.vet_name}` : ""}` : "No"],
          ],
        },
        ...(c.signs.length ? [{ type: "chips", items: c.signs } as Block] : []),
        ...(c.description ? [{ type: "text", text: c.description } as Block] : []),
      ],
    },
    {
      title: "Bitácora",
      blocks: [
        {
          type: "table",
          head: ["Fecha", "Entrada", "Autor"],
          widths: [1.3, 5, 1.5],
          rows: updates.map((u) => [
            formatDateTime(u.created_at, ctx.org.timezone),
            `${u.status_to && u.status_to !== u.status_from ? `[${INCIDENT_STATUS[u.status_to as IncidentStatus]?.label ?? u.status_to}] ` : ""}${u.body}`,
            memberName(members, u.author_id),
          ]),
        },
      ],
    },
  ];
  if (c.resolution) sections.push({ title: "Resolución", blocks: [{ type: "text", text: `${c.resolved_at ? `${formatDateTime(c.resolved_at, ctx.org.timezone)}. ` : ""}${c.resolution}` }] });
  if (c.suspected_outbreak)
    sections.push({
      title: "Sospecha de brote",
      blocks: [{ type: "notice", tone: "danger", title: "Evaluación profesional", text: "El profesional veterinario interviniente evalúa la notificación a la autoridad sanitaria (SENASA) y las medidas de aislamiento." }],
    });
  return { type: "incident", title: "Informe de caso sanitario", subtitle: `${c.code} — ${c.title}`, entityId: id, sections, disclaimer: GENERAL_DISCLAIMER };
}

// --- 4. Análisis de VETGUARD Intelligence --------------------------------------------------
async function analysisReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const id = need(p.id);
  const { data: a } = await ctx.supabase.from("ai_analyses").select("*, animals(code, name)").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (!a) throw new AppError("Análisis no encontrado.", 404);
  const r = a.result as AnalysisData;
  const members = await getMembers(ctx);
  const animal = a.animals as unknown as { code: string; name: string | null } | null;
  const u = URGENCY[a.urgency as Urgency];
  const level = { low: "bajo", moderate: "moderado", high: "alto" } as const;
  return {
    type: "analysis",
    title: "Análisis orientativo — VETGUARD Intelligence",
    subtitle: r.suggested_title,
    entityId: id,
    disclaimer: AI_DISCLAIMER,
    sections: [
      {
        title: "Consulta",
        blocks: [
          {
            type: "kv",
            items: [
              ["Fecha", formatDateTime(a.created_at, ctx.org.timezone)],
              ["Solicitado por", memberName(members, a.created_by)],
              ["Animal", animal ? (animal.name ?? animal.code) : "No vinculado"],
              ["Imágenes analizadas", String(a.image_count)],
              ["Modelo", a.model],
            ],
          },
          { type: "text", text: a.input_text },
        ],
      },
      {
        title: "Prioridad de atención",
        blocks: [
          { type: "notice", tone: a.urgency === "emergency" ? "danger" : a.urgency === "urgent" ? "warning" : "default", title: `${u.label}: ${u.description}`, text: r.urgency_reason },
          ...(r.vet_indications.length ? [{ type: "list", items: r.vet_indications } as Block] : []),
        ],
      },
      { title: "Signos observados", blocks: [{ type: "text", text: r.summary }, { type: "chips", items: r.observed_signs }] },
      { title: "Hipótesis orientativas (educativas, no diagnósticas)", blocks: [{ type: "list", items: r.hypotheses.map((h) => `${h.name}: ${h.rationale}`) }] },
      { title: "Riesgos", blocks: [{ type: "list", items: r.risks.map((x) => `${x.risk} (riesgo ${level[x.level]})`) }] },
      ...(r.zoonotic_risk ? [{ title: "Riesgo para personas", blocks: [{ type: "notice", tone: "warning", title: "Posible zoonosis", text: r.zoonotic_note } as Block] }] : []),
      { title: "Medidas preventivas", blocks: [{ type: "list", items: r.preventive_measures }] },
      { title: "Bioseguridad", blocks: [{ type: "list", items: r.biosecurity_measures }] },
      ...(r.questions.length ? [{ title: "Información a completar", blocks: [{ type: "list", items: r.questions } as Block] }] : []),
      { title: "Limitaciones", blocks: [{ type: "text", text: r.limitations, tone: "muted" }] },
    ],
  };
}

// --- 5. Situación sanitaria de un establecimiento -----------------------------------------
async function establishmentReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const id = need(p.id ?? p.establishment);
  const { data: e } = await ctx.supabase.from("establishments").select("*").eq("org_id", ctx.org.id).eq("id", id).maybeSingle();
  if (!e) throw new AppError("Establecimiento no encontrado.", 404);
  const [animals, incidents, tasks, insp] = await Promise.all([
    ctx.supabase.from("animals").select("code, name, health_status, species(name)").eq("org_id", ctx.org.id).eq("establishment_id", id).is("archived_at", null).order("code").limit(2000),
    ctx.supabase.from("incidents").select("code, title, severity, status, occurred_at, suspected_outbreak").eq("org_id", ctx.org.id).eq("establishment_id", id).in("status", ["open", "monitoring"]).order("occurred_at", { ascending: false }),
    ctx.supabase.from("tasks").select("kind, title, due_date").eq("org_id", ctx.org.id).eq("establishment_id", id).eq("status", "pending").order("due_date").limit(100),
    ctx.supabase.from("inspections").select("performed_at, kind, checklist").eq("org_id", ctx.org.id).eq("establishment_id", id).is("voided_at", null).order("performed_at", { ascending: false }).limit(200),
  ]);
  const list = (animals.data ?? []) as unknown as { code: string; name: string | null; health_status: keyof typeof HEALTH_STATUS; species: { name: string } | null }[];
  const bySpecies = new Map<string, number>();
  for (const a of list) bySpecies.set(a.species?.name ?? "—", (bySpecies.get(a.species?.name ?? "—") ?? 0) + 1);
  const follow = list.filter((a) => HEALTH_STATUS[a.health_status].followUp);
  const lastBio = (insp.data ?? []).find((i) => i.kind === "biosecurity");
  const score = lastBio ? checklistScore(lastBio.checklist as Record<string, unknown>) : null;
  return {
    type: "establishment",
    title: "Situación sanitaria del establecimiento",
    subtitle: e.name,
    entityId: id,
    disclaimer: GENERAL_DISCLAIMER,
    sections: [
      {
        title: "Establecimiento",
        blocks: [
          {
            type: "kv",
            items: [
              ["Nombre", e.name],
              ["Tipo", ESTABLISHMENT_KIND[e.kind] ?? e.kind],
              ["Zona", e.zone ?? "—"],
              ["Localidad", e.locality ?? "—"],
              ["Registro (RENSPA u otro)", e.registry_number ?? "—"],
              ["Responsable", e.responsible_name ?? "—"],
              ["Animales activos", String(list.length)],
              ["En seguimiento", String(follow.length)],
              ["Inspecciones registradas", String((insp.data ?? []).length)],
              ["Última inspección", d((insp.data ?? [])[0]?.performed_at)],
              ["Último relevamiento de bioseguridad", lastBio ? `${d(lastBio.performed_at)}${score?.pct != null ? ` · ${score.pct}%` : ""}` : "Sin relevamientos"],
            ],
          },
        ],
      },
      { title: "Animales por especie", blocks: [{ type: "table", head: ["Especie", "Animales"], widths: [4, 1], rows: [...bySpecies.entries()].map(([k, v]) => [k, String(v)]) }] },
      {
        title: "Animales en seguimiento",
        blocks: [{ type: "table", head: ["Identificador", "Nombre", "Especie", "Estado"], rows: follow.map((a) => [a.code, a.name ?? "", a.species?.name ?? "", HEALTH_STATUS[a.health_status].label]), empty: "Ningún animal en seguimiento." }],
      },
      {
        title: "Casos activos",
        blocks: [
          {
            type: "table",
            head: ["Fecha", "Código", "Caso", "Severidad", "Estado"],
            widths: [1.1, 1, 3.5, 1, 1.2],
            rows: (incidents.data ?? []).map((c) => [d(c.occurred_at), c.code, `${c.suspected_outbreak ? "[Sospecha de brote] " : ""}${c.title}`, SEVERITY[c.severity as Severity].label, INCIDENT_STATUS[c.status as IncidentStatus].label]),
            empty: "Sin casos activos.",
          },
        ],
      },
      {
        title: "Tareas pendientes",
        blocks: [{ type: "table", head: ["Fecha", "Tipo", "Tarea"], widths: [1, 1.5, 5], rows: (tasks.data ?? []).map((t) => [d(t.due_date), TASK_KIND[t.kind as TaskKind], t.title]), empty: "Sin tareas pendientes." }],
      },
    ],
  };
}

function period(p: ReportParams, ctx: OrgContext) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.org.timezone }).format(new Date());
  const to = p.to && /^\d{4}-\d{2}-\d{2}$/.test(p.to) ? p.to : today;
  const from = p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from) ? p.from : new Date(Date.parse(`${to}T12:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
  if (from > to) throw new AppError("El rango de fechas no es válido.", 400);
  return { from, to };
}

// --- 6. Resumen sanitario del período --------------------------------------------------
async function periodReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const { from, to } = period(p, ctx);
  const { data, error } = await ctx.supabase.rpc("statistics_summary", { p_org: ctx.org.id, p_from: from, p_to: to });
  if (error) throw error;
  const s = data as {
    species: { name: string; animals: number; follow_up: number; incidents: number; inspections: number; vaccinated_365: number }[];
    totals: { incidents: number; inspections: number; animals: number; health_events: number };
    severity: Partial<Record<Severity, number>>;
    top_signs: { sign: string; count: number }[];
    recurrent_animals: { code: string; name: string | null; incidents: number }[];
    outbreaks: { code: string; title: string; occurred_at: string; establishment: string | null; affected: number; vet_notified: boolean }[];
    resolution_days: number | null;
  };
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
  return {
    type: "period",
    title: "Resumen sanitario del período",
    subtitle: `${d(from)} al ${d(to)}`,
    disclaimer: GENERAL_DISCLAIMER,
    sections: [
      {
        title: "Indicadores",
        blocks: [
          {
            type: "kv",
            columns: 4,
            items: [
              ["Animales activos", String(s.totals.animals)],
              ["Inspecciones", String(s.totals.inspections)],
              ["Actuaciones sanitarias", String(s.totals.health_events)],
              ["Casos", String(s.totals.incidents)],
              ["Casos críticos", String(s.severity.critical ?? 0)],
              ["Casos graves", String(s.severity.high ?? 0)],
              ["Sospechas de brote", String(s.outbreaks.length)],
              ["Días prom. de resolución", s.resolution_days != null ? String(s.resolution_days) : "—"],
            ],
          },
        ],
      },
      {
        title: "Por especie",
        blocks: [
          {
            type: "table",
            head: ["Especie", "Animales", "Seguimiento", "Casos", "Inspecciones", "Vacunación 12 m"],
            rows: s.species.map((r) => [r.name, String(r.animals), String(r.follow_up), String(r.incidents), String(r.inspections), pct(r.vaccinated_365, r.animals)]),
          },
        ],
      },
      { title: "Signos más frecuentes", blocks: [{ type: "table", head: ["Signo", "Registros"], widths: [5, 1], rows: s.top_signs.map((t) => [t.sign, String(t.count)]), empty: "Sin signos registrados." }] },
      {
        title: "Animales con casos repetidos",
        blocks: [{ type: "table", head: ["Animal", "Casos"], widths: [5, 1], rows: s.recurrent_animals.map((a) => [a.name ? `${a.name} (${a.code})` : a.code, String(a.incidents)]), empty: "Ninguno." }],
      },
      {
        title: "Registro de brotes sospechados",
        blocks: [
          {
            type: "table",
            head: ["Fecha", "Código", "Caso", "Establecimiento", "Afectados", "Vet. notificado"],
            widths: [1, 1, 3, 2, 0.9, 1],
            rows: s.outbreaks.map((o) => [d(o.occurred_at), o.code, o.title, o.establishment ?? "", String(o.affected), o.vet_notified ? "Sí" : "No"]),
            empty: "Sin sospechas de brote en el período.",
          },
        ],
      },
    ],
  };
}

// --- 7. Plan sanitario: vacunaciones y desparasitaciones ---------------------------------------
async function vaccinationReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const { from, to } = period(p, ctx);
  const est = p.establishment && /^[0-9a-f-]{36}$/i.test(p.establishment) ? p.establishment : null;
  let done = ctx.supabase
    .from("health_events")
    .select("kind, event_date, product, batch, prescribed_by, administered_by, animals!inner(code, name, establishment_id)")
    .eq("org_id", ctx.org.id)
    .in("kind", ["vaccination", "deworming"])
    .is("voided_at", null)
    .gte("event_date", from)
    .lte("event_date", to)
    .order("event_date")
    .limit(3000);
  let pending = ctx.supabase
    .from("tasks")
    .select("kind, title, due_date, animals(code, name)")
    .eq("org_id", ctx.org.id)
    .in("kind", ["vaccination", "deworming"])
    .eq("status", "pending")
    .lte("due_date", new Date(Date.parse(`${to}T12:00:00Z`) + 60 * 86_400_000).toISOString().slice(0, 10))
    .order("due_date")
    .limit(3000);
  if (est) {
    done = done.eq("animals.establishment_id", est);
    pending = pending.eq("establishment_id", est);
  }
  const [dRes, pRes, estRes] = await Promise.all([done, pending, est ? ctx.supabase.from("establishments").select("name").eq("org_id", ctx.org.id).eq("id", est).maybeSingle() : Promise.resolve({ data: null })]);
  const name = (a: { code: string; name: string | null } | null) => (a ? (a.name ? `${a.name} (${a.code})` : a.code) : "—");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: ctx.org.timezone }).format(new Date());
  return {
    type: "vaccination",
    title: "Plan sanitario: vacunaciones y desparasitaciones",
    subtitle: `${d(from)} al ${d(to)}${estRes.data ? ` · ${estRes.data.name}` : ""}`,
    disclaimer: "Los productos y esquemas corresponden a las indicaciones registradas por profesionales veterinarios. " + GENERAL_DISCLAIMER,
    sections: [
      {
        title: "Aplicaciones registradas en el período",
        blocks: [
          {
            type: "table",
            head: ["Fecha", "Tipo", "Animal", "Producto / lote", "Profesional / aplicó"],
            widths: [1, 1.3, 2, 2.4, 2],
            rows: (dRes.data ?? []).map((e) => [
              d(e.event_date),
              HEALTH_EVENT_KIND[e.kind as HealthEventKind],
              name(e.animals as unknown as { code: string; name: string | null }),
              [e.product, e.batch ? `lote ${e.batch}` : ""].filter(Boolean).join(" · "),
              e.prescribed_by ?? e.administered_by ?? "",
            ]),
          },
        ],
      },
      {
        title: "Pendientes y próximas (hasta 60 días después del período)",
        blocks: [
          {
            type: "table",
            head: ["Fecha", "Tipo", "Animal", "Tarea", "Situación"],
            widths: [1, 1.3, 2, 3, 1],
            rows: (pRes.data ?? []).map((t) => [d(t.due_date), TASK_KIND[t.kind as TaskKind], name(t.animals as unknown as { code: string; name: string | null } | null), t.title, t.due_date < today ? "VENCIDA" : "Programada"]),
            empty: "Sin aplicaciones pendientes.",
          },
        ],
      },
    ],
  };
}

// --- 8. Bioseguridad de la organización ---------------------------------------------------------
async function biosecurityReport(ctx: OrgContext, p: ReportParams): Promise<ReportModel> {
  const est = p.establishment && /^[0-9a-f-]{36}$/i.test(p.establishment) ? p.establishment : null;
  let q = ctx.supabase.from("inspections").select("id, performed_at, checklist, observations, establishment_id, establishments(name)").eq("org_id", ctx.org.id).eq("kind", "biosecurity").is("voided_at", null).order("performed_at", { ascending: false }).limit(500);
  if (est) q = q.eq("establishment_id", est);
  const { data } = await q;
  const latest = new Map<string, { date: string; name: string; checklist: Record<string, unknown> }>();
  for (const i of data ?? []) {
    const key = i.establishment_id ?? "none";
    if (!latest.has(key)) latest.set(key, { date: i.performed_at, name: (i.establishments as unknown as { name: string } | null)?.name ?? "Sin establecimiento", checklist: (i.checklist ?? {}) as Record<string, unknown> });
  }
  const items = BIOSECURITY_CHECKLIST.flatMap((s) => s.items.map((it) => ({ ...it, section: s.title })));
  const fails = items
    .map((it) => ({ it, n: [...latest.values()].filter((l) => l.checklist[it.key] === "fail").length }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n);
  return {
    type: "biosecurity",
    title: "Informe de bioseguridad",
    subtitle: est ? ([...latest.values()][0]?.name ?? "Establecimiento") : "Último relevamiento de cada establecimiento",
    disclaimer: "Lista de verificación general de prevención. No reemplaza la normativa vigente ni las indicaciones del profesional veterinario.",
    sections: [
      {
        title: "Cumplimiento por establecimiento",
        blocks: [
          {
            type: "table",
            head: ["Establecimiento", "Fecha", "Cumple", "No cumple", "Cumplimiento"],
            widths: [3, 1.2, 0.9, 0.9, 1.1],
            rows: [...latest.values()].map((l) => {
              const s = checklistScore(l.checklist);
              return [l.name, d(l.date), String(s.ok), String(s.fail), s.pct != null ? `${s.pct}%` : "—"];
            }),
            empty: "No hay relevamientos de bioseguridad registrados.",
          },
        ],
      },
      {
        title: "Puntos a corregir",
        blocks: [{ type: "table", head: ["Área", "Ítem", "Establecimientos"], widths: [1.8, 4, 1.2], rows: fails.map((f) => [f.it.section, f.it.label, String(f.n)]), empty: "Sin incumplimientos." }],
      },
    ],
  };
}

export const REPORTS = {
  animal: { label: "Ficha sanitaria del animal", needs: "animal", load: animalReport },
  inspection: { label: "Informe de inspección", needs: "id", load: inspectionReport },
  incident: { label: "Informe de caso sanitario", needs: "id", load: incidentReport },
  analysis: { label: "Análisis de VETGUARD Intelligence", needs: "id", load: analysisReport },
  establishment: { label: "Situación sanitaria de un establecimiento", needs: "establishment", load: establishmentReport },
  period: { label: "Resumen sanitario del período", needs: "period", load: periodReport },
  vaccination: { label: "Plan sanitario: vacunaciones y desparasitaciones", needs: "period", load: vaccinationReport },
  biosecurity: { label: "Informe de bioseguridad", needs: "optional-establishment", load: biosecurityReport },
} as const satisfies Record<string, { label: string; needs: string; load: (ctx: OrgContext, p: ReportParams) => Promise<ReportModel> }>;

export type ReportType = keyof typeof REPORTS;
