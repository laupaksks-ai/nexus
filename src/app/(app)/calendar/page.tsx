import Link from "next/link";
import type { Metadata } from "next";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { addDays, diffDays, endOfMonth, isIsoDate, relativeDue, startOfMonth, todayIn, weekStart } from "@/lib/dates";
import { TASK_KIND, TASK_PRIORITY, TASK_STATUS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { TaskControls, TaskDialog } from "@/modules/tasks/task-forms";
import { getEstablishments, getMembers, memberName } from "@/server/lookups";
import type { Task, TaskKind } from "@/types/domain";

export const metadata: Metadata = { title: "Calendario sanitario" };

const VIEWS = { month: "Mes", week: "Semana", day: "Día", overdue: "Vencidas" } as const;
type View = keyof typeof VIEWS;
const UUID_RE = /^[0-9a-f-]{36}$/i;
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

type Row = Task & { animals: { id: string; code: string; name: string | null } | null; establishments: { name: string } | null };

const KIND_DOT: Record<TaskKind, string> = {
  vaccination: "bg-sky-400",
  deworming: "bg-amber-400",
  inspection: "bg-primary",
  vet_control: "bg-violet-400",
  treatment_followup: "bg-rose-400",
  follow_up: "bg-teal-300",
  reminder: "bg-slate-400",
  other: "bg-slate-500",
};

function monthTitle(date: string) {
  const s = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function dayTitle(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) {
  const s = new Intl.DateTimeFormat("es-AR", { ...opts, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function shiftMonth(date: string, n: number) {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1, 12)).toISOString().slice(0, 10);
}

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const today = todayIn(ctx.org.timezone);
  const view: View = str("view") in VIEWS ? (str("view") as View) : "month";
  const date = isIsoDate(str("date")) ? str("date") : today;
  const f = {
    kind: str("kind") in TASK_KIND ? (str("kind") as TaskKind) : "",
    animal: UUID_RE.test(str("animal")) ? str("animal") : "",
    establishment: UUID_RE.test(str("establishment")) ? str("establishment") : "",
    mine: str("mine") === "1" ? "1" : "",
    status: ["pending", "all"].includes(str("status")) ? str("status") : "",
  };
  const highlight = UUID_RE.test(str("task")) ? str("task") : "";

  let from: string;
  let to: string;
  if (view === "month") {
    from = weekStart(startOfMonth(date));
    to = addDays(weekStart(endOfMonth(date)), 6);
  } else if (view === "week") {
    from = weekStart(date);
    to = addDays(from, 6);
  } else if (view === "day") {
    from = to = date;
  } else {
    from = "2000-01-01";
    to = addDays(today, -1);
  }

  let q = ctx.supabase
    .from("tasks")
    .select("*, animals(id, code, name), establishments(name)")
    .eq("org_id", ctx.org.id)
    .gte("due_date", from)
    .lte("due_date", to);
  if (view === "overdue" || f.status === "pending") q = q.eq("status", "pending");
  else if (f.status !== "all") q = q.neq("status", "cancelled");
  if (f.kind) q = q.eq("kind", f.kind);
  if (f.animal) q = q.eq("animal_id", f.animal);
  if (f.establishment) q = q.eq("establishment_id", f.establishment);
  if (f.mine) q = q.eq("assigned_to", ctx.user.id);

  const [{ data, error }, members, establishments, animalRes, overdueRes] = await Promise.all([
    q.order("due_date").order("created_at").limit(view === "month" ? 1500 : 500),
    getMembers(ctx),
    getEstablishments(ctx),
    f.animal ? ctx.supabase.from("animals").select("id, code, name").eq("org_id", ctx.org.id).eq("id", f.animal).maybeSingle() : Promise.resolve({ data: null }),
    ctx.supabase.from("tasks").select("id", { count: "exact", head: true }).eq("org_id", ctx.org.id).eq("status", "pending").lt("due_date", today),
  ]);
  if (error) throw error;
  const tasks = (data ?? []) as unknown as Row[];
  const animal = animalRes.data as { id: string; code: string; name: string | null } | null;
  const writer = can(ctx.role, "records:create");
  const overdueCount = overdueRes.count ?? 0;

  const keep = Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as Record<string, string>;
  const href = (p: Record<string, string>) => `/calendar?${new URLSearchParams({ ...keep, view, date, ...p })}`;
  const byDay = new Map<string, Row[]>();
  for (const t of tasks) byDay.set(t.due_date, [...(byDay.get(t.due_date) ?? []), t]);

  const step = view === "month" ? (n: number) => shiftMonth(date, n) : view === "week" ? (n: number) => addDays(date, 7 * n) : (n: number) => addDays(date, n);
  const heading =
    view === "month"
      ? monthTitle(date)
      : view === "week"
        ? `Semana del ${dayTitle(from, { day: "numeric", month: "short" })} al ${dayTitle(to, { day: "numeric", month: "short" })}`
        : view === "day"
          ? dayTitle(date)
          : `${tasks.length} tareas vencidas`;

  return (
    <>
      <PageHeader
        eyebrow="Agenda"
        title="Calendario sanitario"
        description={animal ? `Tareas de ${animal.name ?? animal.code}.` : "Vacunaciones, desparasitaciones, controles, inspecciones y seguimientos."}
        actions={
          writer ? <TaskDialog members={members} defaultDate={view === "overdue" ? today : date < today ? today : date} animal={animal ? { id: animal.id, label: animal.name ?? animal.code } : null} /> : null
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Vista" className="inline-flex rounded-lg border border-border bg-card p-0.5">
            {(Object.keys(VIEWS) as View[]).map((v) => (
              <Link
                key={v}
                role="tab"
                aria-selected={view === v}
                href={href({ view: v })}
                className={cn("rounded-md px-3 py-1.5 text-sm text-muted-foreground transition-colors", view === v && "bg-secondary text-foreground")}
              >
                {VIEWS[v]}
                {v === "overdue" && overdueCount ? <span className="ml-1.5 rounded-full bg-destructive/20 px-1.5 text-xs text-destructive">{overdueCount}</span> : null}
              </Link>
            ))}
          </div>
          {view !== "overdue" ? (
            <div className="flex items-center gap-1">
              <Button asChild size="icon" variant="ghost" aria-label="Anterior">
                <Link href={href({ date: step(-1) })}>
                  <ChevronLeft />
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={href({ date: today })}>Hoy</Link>
              </Button>
              <Button asChild size="icon" variant="ghost" aria-label="Siguiente">
                <Link href={href({ date: step(1) })}>
                  <ChevronRight />
                </Link>
              </Button>
            </div>
          ) : null}
          <h2 className="text-base font-medium">{heading}</h2>
        </div>
        <FilterForm action="/calendar" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="date" value={date} />
          {f.animal ? <input type="hidden" name="animal" value={f.animal} /> : null}
          <NativeSelect name="kind" defaultValue={f.kind} aria-label="Tipo" className="h-9 w-auto">
            <option value="">Todos los tipos</option>
            {(Object.keys(TASK_KIND) as TaskKind[]).map((k) => (
              <option key={k} value={k}>
                {TASK_KIND[k]}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect name="establishment" defaultValue={f.establishment} aria-label="Establecimiento" className="h-9 w-auto max-w-48">
            <option value="">Todos los establecimientos</option>
            {establishments.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </NativeSelect>
          {view !== "overdue" ? (
            <NativeSelect name="status" defaultValue={f.status} aria-label="Estado" className="h-9 w-auto">
              <option value="">Pendientes y cumplidas</option>
              <option value="pending">Solo pendientes</option>
              <option value="all">Incluir canceladas</option>
            </NativeSelect>
          ) : null}
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <input type="checkbox" name="mine" value="1" defaultChecked={Boolean(f.mine)} className="size-4 accent-[var(--primary)]" /> Asignadas a mí
          </label>
          {animal ? (
            <Link href={`/calendar?${new URLSearchParams({ view, date })}`} className="text-sm text-primary hover:underline">
              Quitar filtro de animal
            </Link>
          ) : null}
        </FilterForm>
      </div>

      {view === "month" ? (
        <Card className="overflow-hidden p-0">
          <div className="grid grid-cols-7 border-b border-border text-center text-xs text-muted-foreground">
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: diffDays(to, from) + 1 }, (_, i) => addDays(from, i)).map((d) => {
              const items = byDay.get(d) ?? [];
              const inMonth = d.slice(0, 7) === date.slice(0, 7);
              const pending = items.filter((t) => t.status === "pending");
              const late = d < today && pending.length > 0;
              return (
                <Link
                  key={d}
                  href={href({ view: "day", date: d })}
                  aria-label={`${dayTitle(d)}: ${items.length} tareas`}
                  className={cn(
                    "min-h-20 border-b border-r border-border p-1.5 text-left transition-colors hover:bg-secondary/40 sm:min-h-28",
                    !inMonth && "bg-background/40 text-muted-foreground/60",
                  )}
                >
                  <span className={cn("inline-flex size-6 items-center justify-center rounded-full text-xs", d === today && "bg-primary font-semibold text-primary-foreground", late && d !== today && "text-destructive")}>
                    {Number(d.slice(8))}
                  </span>
                  <ul className="mt-1 hidden gap-0.5 sm:grid">
                    {items.slice(0, 3).map((t) => (
                      <li key={t.id} className={cn("flex items-center gap-1 truncate text-[11px]", t.status === "done" && "text-muted-foreground line-through")}>
                        <span className={cn("size-1.5 shrink-0 rounded-full", KIND_DOT[t.kind])} aria-hidden />
                        <span className="truncate">{t.title}</span>
                      </li>
                    ))}
                    {items.length > 3 ? <li className="text-[11px] text-muted-foreground">+{items.length - 3} más</li> : null}
                  </ul>
                  {items.length ? (
                    <span className={cn("mt-1 inline-flex rounded-full px-1.5 text-[11px] sm:hidden", late ? "bg-destructive/20 text-destructive" : "bg-primary/15 text-primary")}>{items.length}</span>
                  ) : null}
                </Link>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-border px-4 py-3 text-xs text-muted-foreground">
            {(Object.keys(TASK_KIND) as TaskKind[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5">
                <span className={cn("size-2 rounded-full", KIND_DOT[k])} aria-hidden /> {TASK_KIND[k]}
              </span>
            ))}
          </div>
        </Card>
      ) : tasks.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title={view === "overdue" ? "No hay tareas vencidas" : "Sin tareas en este período"}
          description={view === "overdue" ? "Todo al día." : "Las tareas se generan al registrar próximas fechas, seguimientos de inspecciones o protocolos validados."}
        />
      ) : (
        <div className="grid gap-5">
          {[...byDay.entries()].map(([d, items]) => (
            <section key={d} aria-labelledby={`d-${d}`}>
              <h3 id={`d-${d}`} className="mb-2 flex items-center gap-2 text-sm font-medium">
                {dayTitle(d)}
                <span className={cn("text-xs", d < today ? "text-destructive" : "text-muted-foreground")}>{relativeDue(d, today)}</span>
              </h3>
              <Card className="divide-y divide-border p-0">
                {items.map((t) => (
                  <TaskRow key={t.id} t={t} today={today} highlight={t.id === highlight} assignee={t.assigned_to ? memberName(members, t.assigned_to) : null} writer={writer} />
                ))}
              </Card>
            </section>
          ))}
        </div>
      )}
      <p className="mt-6 text-xs text-muted-foreground">
        Las tareas generadas por protocolos provienen únicamente de protocolos validados por un profesional veterinario (Configuración → Protocolos).
      </p>
    </>
  );
}

function TaskRow({ t, today, highlight, assignee, writer }: { t: Row; today: string; highlight: boolean; assignee: string | null; writer: boolean }) {
  const late = t.status === "pending" && t.due_date < today;
  return (
    <CardContent id={`task-${t.id}`} className={cn("flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between", highlight && "bg-primary/5 ring-1 ring-primary/40 ring-inset")}>
      <div className="min-w-0">
        <p className={cn("flex items-center gap-2 font-medium", t.status !== "pending" && "text-muted-foreground line-through")}>
          <span className={cn("size-2 shrink-0 rounded-full", KIND_DOT[t.kind])} aria-hidden />
          {t.title}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="outline">{TASK_KIND[t.kind]}</Badge>
          {t.priority !== "normal" ? <Badge variant={TASK_PRIORITY[t.priority].variant}>{TASK_PRIORITY[t.priority].label}</Badge> : null}
          {late ? <Badge variant="destructive">Vencida · {relativeDue(t.due_date, today)}</Badge> : null}
          {t.status !== "pending" ? <Badge variant={t.status === "done" ? "success" : "secondary"}>{TASK_STATUS[t.status]}</Badge> : null}
          {t.animals ? (
            <Link href={`/animals/${t.animals.id}`} className="hover:text-primary">
              {t.animals.name ?? t.animals.code}
            </Link>
          ) : null}
          {t.establishments ? <span>· {t.establishments.name}</span> : null}
          {assignee ? <span>· {assignee}</span> : null}
          {t.source === "protocol" ? <span>· Protocolo validado</span> : null}
          {t.incident_id ? (
            <Link href={`/incidents/${t.incident_id}`} className="hover:text-primary">
              · Ver caso
            </Link>
          ) : null}
        </div>
        {t.description ? <p className="mt-1 text-sm text-muted-foreground">{t.description}</p> : null}
        {t.completion_notes ? <p className="mt-1 text-sm">Nota: {t.completion_notes}</p> : null}
      </div>
      {writer && t.status !== "cancelled" ? (
        <div className="shrink-0 sm:max-w-xs">
          <TaskControls id={t.id} status={t.status} dueDate={t.due_date} />
        </div>
      ) : null}
    </CardContent>
  );
}
