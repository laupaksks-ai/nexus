import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BellRing, ClipboardCheck, FileDown, Pencil, Printer, ShieldAlert, Sparkles } from "lucide-react";
import { AnimalAvatar } from "@/components/animals/animal-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { can } from "@/lib/auth/permissions";
import { requireOrg, type OrgContext } from "@/lib/auth/session";
import { relativeDue, todayIn } from "@/lib/dates";
import { formatDate, formatDateTime } from "@/lib/format";
import { ageLabel, ALERT_SEVERITY, animalLabel, HEALTH_EVENT_KIND, HEALTH_STATUS, SEX_LABELS, TASK_KIND } from "@/lib/labels";
import { alertHref } from "@/lib/links";
import { cn } from "@/lib/utils";
import { uuid } from "@/lib/validation/schemas";
import { ArchiveAnimalDialog, DeleteAnimalButton, RestoreAnimalButton, RotateQrButton } from "@/modules/animals/animal-actions";
import { HealthEventCard, IncidentRow, InspectionCard, NoteCard } from "@/modules/animals/tabs/records";
import { UploadButton } from "@/modules/attachments/upload-button";
import { Gallery } from "@/modules/attachments/gallery";
import { HealthEventDialog, HealthStatusSelect, NoteForm } from "@/modules/health/health-forms";
import { InspectionComparison } from "@/modules/inspections/comparison";
import {
  ANIMAL_TABS,
  getAnimal,
  getAnimalAlerts,
  getAnimalCounts,
  getAnimalTasks,
  getAttachments,
  getHealthEvents,
  getIncidents,
  getInspections,
  getNotes,
  getTimeline,
  TAB_EVENT_KINDS,
  type AnimalTab,
} from "@/server/animal-detail";
import { getMembers, memberName } from "@/server/lookups";
import { animalQr } from "@/server/qr";
import { signedUrls } from "@/server/storage";
import { ClipboardList, FolderOpen, PawPrint } from "lucide-react";

export async function generateMetadata({ params }: PageProps<"/animals/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: `Animal ${id.slice(0, 8)}` };
}

export default async function AnimalPage({ params, searchParams }: PageProps<"/animals/[id]">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const sp = await searchParams;
  const tab: AnimalTab = ANIMAL_TABS.some((t) => t.key === sp.tab) ? (sp.tab as AnimalTab) : "general";
  const animal = await getAnimal(ctx, id);
  if (!animal) notFound();

  const tz = ctx.org.timezone;
  const today = todayIn(tz);
  const [counts, members, alerts, photoMap] = await Promise.all([getAnimalCounts(ctx, id), getMembers(ctx), getAnimalAlerts(ctx, id), signedUrls(ctx, [animal.photo_path])]);
  const names = (uid: string | null) => memberName(members, uid);
  const label = animalLabel(animal);
  const archived = Boolean(animal.archived_at);
  const canWrite = can(ctx.role, "records:create") && !archived;
  const canVoid = can(ctx.role, "records:void");
  const status = HEALTH_STATUS[animal.health_status];

  return (
    <>
      <section className="mb-5 flex flex-col gap-4 animate-fade-up lg:flex-row lg:items-start lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <AnimalAvatar url={animal.photo_path ? photoMap.get(animal.photo_path) : null} name={label} className="size-20 rounded-2xl sm:size-24" />
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-primary">{animal.code}</p>
            <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-[28px]">{animal.name ?? "Sin nombre"}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {animal.species?.name ?? "—"}
              {animal.breed ? ` · ${animal.breed}` : ""} · {SEX_LABELS[animal.sex]} · {ageLabel(animal.birth_date, animal.birth_date_estimated)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Badge variant={status.variant}>{status.label}</Badge>
              {archived ? <Badge variant="secondary">Dado de baja el {formatDate(animal.archived_at)}</Badge> : null}
              {canWrite && can(ctx.role, "animals:write") ? <HealthStatusSelect animalId={animal.id} status={animal.health_status} /> : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {canWrite ? (
            <>
              <Button asChild size="sm">
                <Link href={`/inspections/new?animal=${animal.id}`}>
                  <ClipboardCheck /> Inspección
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline">
                <Link href={`/incidents/new?animal=${animal.id}`}>
                  <ShieldAlert /> Registrar caso
                </Link>
              </Button>
            </>
          ) : null}
          {can(ctx.role, "ai:use") && !archived ? (
            <Button asChild size="sm" variant="outline">
              <Link href={`/intelligence?animal=${animal.id}`}>
                <Sparkles /> Intelligence
              </Link>
            </Button>
          ) : null}
          <Button asChild size="sm" variant="outline">
            <a href={`/api/reports/animal?id=${animal.id}`} target="_blank" rel="noreferrer">
              <FileDown /> Informe PDF
            </a>
          </Button>
          {can(ctx.role, "animals:write") && !archived ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={`/animals/${animal.id}/edit`}>
                <Pencil /> Editar
              </Link>
            </Button>
          ) : null}
        </div>
      </section>

      {alerts.length ? (
        <div className="mb-4 grid gap-2">
          {alerts.map((a) => (
            <Link
              key={a.id}
              href={alertHref(a)}
              className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 text-sm transition-colors hover:border-primary/40"
            >
              <BellRing className="size-4 shrink-0 text-warning" />
              <Badge variant={ALERT_SEVERITY[a.severity].variant}>{ALERT_SEVERITY[a.severity].label}</Badge>
              <span className="min-w-0 flex-1 truncate">{a.title}</span>
              {a.due_date ? <span className="text-xs text-muted-foreground">{relativeDue(a.due_date, today)}</span> : null}
            </Link>
          ))}
        </div>
      ) : null}

      <nav aria-label="Secciones de la ficha" className="-mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-border px-1 scrollbar-thin">
        {ANIMAL_TABS.map((t) => {
          const active = t.key === tab;
          const count = counts[t.key];
          return (
            <Link
              key={t.key}
              href={t.key === "general" ? `/animals/${animal.id}` : `/animals/${animal.id}?tab=${t.key}`}
              scroll={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex shrink-0 items-center gap-1.5 px-3 pb-3 pt-1 text-sm text-muted-foreground transition-colors hover:text-foreground",
                active && "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary",
              )}
            >
              {t.label}
              {count ? <span className="rounded-full bg-muted px-1.5 text-[10px] tabular text-muted-foreground">{count}</span> : null}
            </Link>
          );
        })}
      </nav>

      <div className="animate-fade-in">
        {tab === "general" ? <GeneralTab ctx={ctx} animal={animal} names={names} canManage={can(ctx.role, "animals:archive")} isAdmin={can(ctx.role, "animals:delete")} canRotate={can(ctx.role, "qr:rotate")} canWrite={canWrite} today={today} /> : null}
        {tab === "history" ? <HistoryTab ctx={ctx} animalId={animal.id} names={names} canVoid={canVoid} tz={tz} /> : null}
        {tab === "vaccinations" || tab === "dewormings" || tab === "treatments" ? (
          <EventsTab ctx={ctx} animalId={animal.id} tab={tab} names={names} canVoid={canVoid} canWrite={canWrite} tz={tz} />
        ) : null}
        {tab === "inspections" ? <InspectionsTab ctx={ctx} animalId={animal.id} names={names} canVoid={canVoid} canWrite={canWrite} tz={tz} /> : null}
        {tab === "files" ? <FilesTab ctx={ctx} animalId={animal.id} canWrite={canWrite} canDelete={canVoid} tz={tz} /> : null}
        {tab === "incidents" ? <IncidentsTab ctx={ctx} animalId={animal.id} canWrite={canWrite} /> : null}
        {tab === "notes" ? <NotesTab ctx={ctx} animalId={animal.id} names={names} canVoid={canVoid} canWrite={canWrite} tz={tz} /> : null}
      </div>
    </>
  );
}

async function GeneralTab({
  ctx,
  animal: a,
  names: n,
  canManage,
  isAdmin,
  canRotate,
  canWrite: w,
  today: t,
}: {
  ctx: OrgContext;
  animal: NonNullable<Awaited<ReturnType<typeof getAnimal>>>;
  names: (id: string | null) => string;
  canManage: boolean;
  isAdmin: boolean;
  canRotate: boolean;
  canWrite: boolean;
  today: string;
}) {
  const [tasks, qr] = await Promise.all([getAnimalTasks(ctx, a.id), animalQr(a.qr_token)]);
  const rows: [string, React.ReactNode][] = [
    ["Identificador interno", <span key="c" className="font-mono">{a.code}</span>],
    ["Caravana / identificación", a.tag_number ?? "—"],
    ["Microchip", a.microchip ? <span key="m" className="font-mono">{a.microchip}</span> : "—"],
    ["Especie", a.species?.name ?? "—"],
    ["Raza", a.breed ?? "—"],
    ["Sexo", SEX_LABELS[a.sex]],
    ["Nacimiento", a.birth_date ? `${formatDate(a.birth_date)}${a.birth_date_estimated ? " (estimada)" : ""}` : "—"],
    ["Edad", ageLabel(a.birth_date, a.birth_date_estimated)],
    ["Pelaje / color", a.color ?? "—"],
    ["Señas particulares", a.markings ?? "—"],
    [
      "Establecimiento",
      a.establishments ? (
        <Link key="e" href={`/establishments/${a.establishments.id}`} className="hover:text-primary">
          {a.establishments.name}
        </Link>
      ) : (
        "—"
      ),
    ],
    ["Ubicación", [a.location_detail, a.establishments?.zone, a.establishments?.locality].filter(Boolean).join(" · ") || "—"],
    ["Responsable del equipo", n(a.responsible_id)],
    ["Propietario / tenedor", a.owner_name ?? "—"],
    ["Contacto", a.owner_contact ?? "—"],
    ["Registrado", `${formatDateTime(a.created_at, ctx.org.timezone)} por ${n(a.created_by)}`],
    ["Última modificación", formatDateTime(a.updated_at, ctx.org.timezone)],
  ];
  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Datos generales</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className="min-w-0 border-b border-border/50 pb-2">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="break-words text-sm">{v}</dd>
              </div>
            ))}
          </dl>
          {a.notes ? <p className="mt-4 whitespace-pre-wrap rounded-lg bg-muted/40 p-3 text-sm">{a.notes}</p> : null}
          {a.archived_reason ? (
            <p className="mt-4 rounded-lg border border-border p-3 text-sm">
              <span className="text-muted-foreground">Motivo de la baja: </span>
              {a.archived_reason}
            </p>
          ) : null}
        </CardContent>
      </Card>
      <div className="grid content-start gap-4">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Código QR</CardTitle>
              <CardDescription>Abre esta ficha solo a miembros de la organización con sesión iniciada.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid justify-items-center gap-3">
            <div className="w-44 rounded-xl bg-white p-2" dangerouslySetInnerHTML={{ __html: qr.svg }} aria-label={`Código QR de ${animalLabel(a)}`} role="img" />
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild size="sm" variant="outline">
                <Link href={`/animals/${a.id}/label`} target="_blank">
                  <Printer /> Imprimir etiqueta
                </Link>
              </Button>
              {canRotate ? <RotateQrButton animalId={a.id} /> : null}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Próximas tareas</CardTitle>
            </div>
            <Button asChild size="sm" variant="ghost">
              <Link href={`/calendar?animal=${a.id}`}>Calendario</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {tasks.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin tareas pendientes.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {tasks.map((task) => (
                  <li key={task.id} className="flex items-center gap-2">
                    <span className={cn("w-24 shrink-0 text-xs tabular", task.due_date < t ? "font-medium text-destructive" : "text-muted-foreground")}>{relativeDue(task.due_date, t)}</span>
                    <Link href={`/calendar?date=${task.due_date}&task=${task.id}`} className="min-w-0 flex-1 truncate hover:text-primary" title={task.title}>
                      {TASK_KIND[task.kind]}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Foto de perfil</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {w ? <UploadButton entityType="animal" entityId={a.id} setProfile accept="image/*" capture label="Tomar / cambiar foto" /> : <p className="text-sm text-muted-foreground">Sin permisos de edición.</p>}
          </CardContent>
        </Card>
        {canManage || isAdmin ? (
          <Card className="border-destructive/20">
            <CardHeader>
              <div>
                <CardTitle>Gestión del registro</CardTitle>
                <CardDescription>La baja conserva todo el historial.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {canManage ? a.archived_at ? <RestoreAnimalButton animalId={a.id} /> : <ArchiveAnimalDialog animalId={a.id} label={animalLabel(a)} /> : null}
              {isAdmin ? <DeleteAnimalButton animalId={a.id} label={animalLabel(a)} /> : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

async function HistoryTab({
  ctx, animalId, names: n, canVoid: cv, tz: z }: { ctx: OrgContext; animalId: string; names: (id: string | null) => string; canVoid: boolean; tz: string }) {
  const items = await getTimeline(ctx, animalId);
  if (!items.length) return <EmptyState icon={ClipboardList} title="Sin historial todavía" description="Las vacunaciones, inspecciones, casos y observaciones aparecerán aquí en orden cronológico." />;
  return (
    <ol className="relative grid gap-3 border-l border-border pl-5">
      {items.map((it) => (
        <li key={`${it.type}-${it.item.id}`} className="relative">
          <span className={cn("absolute -left-[26px] top-4 size-2.5 rounded-full ring-4 ring-background", it.type === "incident" ? "bg-destructive" : it.type === "inspection" ? "bg-info" : it.type === "note" ? "bg-warning" : "bg-primary")} />
          {it.type === "event" ? <HealthEventCard e={it.item} names={n} canVoid={cv} tz={z} /> : null}
          {it.type === "inspection" ? <InspectionCard i={it.item} names={n} canVoid={cv} tz={z} /> : null}
          {it.type === "incident" ? <IncidentRow i={it.item} /> : null}
          {it.type === "note" ? <NoteCard n={it.item} names={n} canVoid={cv} tz={z} /> : null}
        </li>
      ))}
    </ol>
  );
}

async function EventsTab({
  ctx,
  animalId,
  tab: t,
  names: n,
  canVoid: cv,
  canWrite: w,
  tz: z,
}: {
  ctx: OrgContext;
  animalId: string;
  tab: "vaccinations" | "dewormings" | "treatments";
  names: (id: string | null) => string;
  canVoid: boolean;
  canWrite: boolean;
  tz: string;
}) {
  const kinds = TAB_EVENT_KINDS[t]!;
  const events = await getHealthEvents(ctx, animalId, kinds);
  const primaryKind = kinds[0];
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {t === "treatments"
            ? "Tratamientos indicados por profesionales veterinarios, controles, estudios y procedimientos."
            : `Registro de ${HEALTH_EVENT_KIND[primaryKind].toLowerCase()}es con producto, lote y próxima fecha.`}
        </p>
        {w ? <HealthEventDialog animalId={animalId} kind={t === "treatments" ? undefined : primaryKind} /> : null}
      </div>
      {t === "treatments" ? (
        <p className="rounded-lg border border-info/30 bg-info/5 p-3 text-xs text-muted-foreground">
          VETGUARD registra tratamientos tal como fueron indicados por un profesional veterinario. No sugiere medicamentos, dosis ni tratamientos.
        </p>
      ) : null}
      {events.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Sin registros" description="Todavía no se registraron actuaciones de este tipo." />
      ) : (
        events.map((e) => <HealthEventCard key={e.id} e={e} names={n} canVoid={cv} tz={z} />)
      )}
    </div>
  );
}

async function InspectionsTab({
  ctx, animalId, names: n, canVoid: cv, canWrite: w, tz: z }: { ctx: OrgContext; animalId: string; names: (id: string | null) => string; canVoid: boolean; canWrite: boolean; tz: string }) {
  const list = await getInspections(ctx, animalId);
  return (
    <div className="grid gap-4">
      <div className="flex justify-end">
        {w ? (
          <Button asChild size="sm">
            <Link href={`/inspections/new?animal=${animalId}`}>
              <ClipboardCheck /> Nueva inspección
            </Link>
          </Button>
        ) : null}
      </div>
      {list.length === 0 ? (
        <EmptyState icon={ClipboardCheck} title="Sin inspecciones" description="Registrá la primera inspección de campo de este animal." />
      ) : (
        <>
          <Card>
            <CardHeader>
              <div>
                <CardTitle>Comparación de inspecciones</CardTitle>
                <CardDescription>Evolución de las últimas seis inspecciones vigentes.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <InspectionComparison inspections={list} tz={z} />
            </CardContent>
          </Card>
          {list.map((i) => (
            <InspectionCard key={i.id} i={i} names={n} canVoid={cv} tz={z} />
          ))}
        </>
      )}
    </div>
  );
}

async function FilesTab({
  ctx, animalId, canWrite: w, canDelete, tz: z }: { ctx: OrgContext; animalId: string; canWrite: boolean; canDelete: boolean; tz: string }) {
  const files = await getAttachments(ctx, animalId);
  const urls = await signedUrls(ctx, files.map((f) => f.storage_path));
  return (
    <div className="grid gap-4">
      {w ? (
        <div className="flex flex-wrap gap-2">
          <UploadButton entityType="animal" entityId={animalId} accept="image/*" capture label="Tomar foto" variant="default" />
          <UploadButton entityType="animal" entityId={animalId} label="Subir fotos o PDF" />
        </div>
      ) : null}
      {files.length === 0 ? (
        <EmptyState icon={FolderOpen} title="Sin fotos ni documentos" description="Las fotos se reducen en el dispositivo antes de subirse y se guardan en un almacenamiento privado." />
      ) : (
        <Gallery
          canDelete={canDelete}
          items={files.map((f) => ({
            id: f.id,
            url: urls.get(f.storage_path) ?? null,
            file_name: f.file_name,
            kind: f.kind,
            caption: f.caption,
            created: formatDateTime(f.created_at, z),
            size: `${Math.max(1, Math.round(f.size_bytes / 1024))} KB`,
          }))}
        />
      )}
    </div>
  );
}

async function IncidentsTab({
  ctx, animalId, canWrite: w }: { ctx: OrgContext; animalId: string; canWrite: boolean }) {
  const list = await getIncidents(ctx, animalId);
  return (
    <div className="grid gap-3">
      <div className="flex justify-end">
        {w ? (
          <Button asChild size="sm">
            <Link href={`/incidents/new?animal=${animalId}`}>
              <ShieldAlert /> Registrar caso
            </Link>
          </Button>
        ) : null}
      </div>
      {list.length === 0 ? <EmptyState icon={PawPrint} title="Sin incidentes" description="No hay casos registrados para este animal." /> : list.map((i) => <IncidentRow key={i.id} i={i} />)}
    </div>
  );
}

async function NotesTab({
  ctx, animalId, names: n, canVoid: cv, canWrite: w, tz: z }: { ctx: OrgContext; animalId: string; names: (id: string | null) => string; canVoid: boolean; canWrite: boolean; tz: string }) {
  const notes = await getNotes(ctx, animalId);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="grid content-start gap-3">
        {notes.length === 0 ? <EmptyState icon={ClipboardList} title="Sin observaciones" description="Registrá lo observado en el día a día." /> : notes.map((x) => <NoteCard key={x.id} n={x} names={n} canVoid={cv} tz={z} />)}
      </div>
      {w ? (
        <Card className="h-fit">
          <CardContent className="pt-6">
            <NoteForm animalId={animalId} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
