import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Biohazard, BrainCircuit, FileDown, Siren, Stethoscope } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { detectRedFlags } from "@/lib/clinical";
import { formatDateTime } from "@/lib/format";
import { INCIDENT_STATUS, SEVERITY } from "@/lib/labels";
import { uuid } from "@/lib/validation/schemas";
import { Gallery } from "@/modules/attachments/gallery";
import { UploadButton } from "@/modules/attachments/upload-button";
import { IncidentFlagsForm, IncidentStatusForm, IncidentUpdateForm } from "@/modules/incidents/incident-controls";
import { getMembers, memberName } from "@/server/lookups";
import { signedUrls } from "@/server/storage";
import type { Attachment, Incident, IncidentStatus, IncidentUpdate } from "@/types/domain";

export const metadata: Metadata = { title: "Caso" };

type TimelineItem = { at: string; kind: "update" | "inspection" | "created"; title: string; body?: string | null; href?: string; author?: string };

export default async function IncidentPage({ params }: PageProps<"/incidents/[id]">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const { data } = await ctx.supabase
    .from("incidents")
    .select("*, animals(id, code, name), establishments(id, name), species(name)")
    .eq("org_id", ctx.org.id)
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const c = data as Incident & {
    animals: { id: string; code: string; name: string | null } | null;
    establishments: { id: string; name: string } | null;
    species: { name: string } | null;
  };
  const tz = ctx.org.timezone;
  const [members, updRes, attRes, inspRes] = await Promise.all([
    getMembers(ctx),
    ctx.supabase.from("incident_updates").select("*").eq("org_id", ctx.org.id).eq("incident_id", id).order("created_at"),
    ctx.supabase.from("attachments").select("*").eq("org_id", ctx.org.id).eq("entity_type", "incident").eq("entity_id", id).order("created_at"),
    c.animal_id
      ? ctx.supabase
          .from("inspections")
          .select("id, performed_at, kind, general_state, observations, inspector_id")
          .eq("org_id", ctx.org.id)
          .eq("animal_id", c.animal_id)
          .is("voided_at", null)
          .gte("performed_at", c.occurred_at)
          .order("performed_at")
          .limit(20)
      : Promise.resolve({ data: [] as { id: string; performed_at: string; kind: string; general_state: string | null; observations: string | null; inspector_id: string | null }[] }),
  ]);
  const updates = (updRes.data ?? []) as IncidentUpdate[];
  const attachments = (attRes.data ?? []) as Attachment[];
  const urls = await signedUrls(ctx, attachments.map((a) => a.storage_path));
  const flags = detectRedFlags(`${c.title}\n${c.description ?? ""}`, c.signs, null);
  const open = c.status !== "resolved" && c.status !== "closed";
  const writer = can(ctx.role, "records:create");

  const timeline: TimelineItem[] = [
    { at: c.created_at, kind: "created" as const, title: "Caso registrado", body: c.source === "intelligence" ? "Origen: análisis de VETGUARD Intelligence." : c.source === "inspection" ? "Origen: inspección de campo." : null, author: memberName(members, c.created_by) },
    ...updates.map((u) => ({
      at: u.created_at,
      kind: "update" as const,
      title: u.status_to && u.status_from !== u.status_to ? `Estado: ${INCIDENT_STATUS[u.status_to as IncidentStatus]?.label ?? u.status_to}` : "Seguimiento",
      body: u.body,
      author: memberName(members, u.author_id),
    })),
    ...(inspRes.data ?? [])
      .filter((i) => i.id !== c.inspection_id)
      .map((i) => ({ at: i.performed_at, kind: "inspection" as const, title: "Inspección de control", body: i.observations, href: `/inspections/${i.id}`, author: memberName(members, i.inspector_id) })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const subject = c.animals ? (
    <Link href={`/animals/${c.animals.id}`} className="text-primary hover:underline">
      {c.animals.name ?? c.animals.code}
    </Link>
  ) : (
    `Grupo · ${c.affected_count} animales`
  );

  return (
    <>
      <PageHeader
        eyebrow={`Caso ${c.code}`}
        title={c.title}
        description={`${formatDateTime(c.occurred_at, tz)}${c.establishments ? ` · ${c.establishments.name}` : ""}`}
        actions={
          <>
            {writer && c.animal_id && open ? (
              <Button asChild variant="outline">
                <Link href={`/inspections/new?animal=${c.animal_id}`}>
                  <Stethoscope /> Inspección de control
                </Link>
              </Button>
            ) : null}
            {can(ctx.role, "ai:use") ? (
              <Button asChild variant="outline">
                <Link href={`/intelligence?incident=${c.id}${c.animal_id ? `&animal=${c.animal_id}` : ""}`}>
                  <BrainCircuit /> Intelligence
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <a href={`/api/reports/incident?id=${c.id}`} target="_blank" rel="noreferrer">
                <FileDown /> PDF
              </a>
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap gap-1.5">
        <Badge variant={INCIDENT_STATUS[c.status].variant}>{INCIDENT_STATUS[c.status].label}</Badge>
        <Badge variant={SEVERITY[c.severity].variant}>Severidad {SEVERITY[c.severity].label.toLowerCase()}</Badge>
        {c.suspected_outbreak ? (
          <Badge variant="destructive">
            <Siren /> Sospecha de brote
          </Badge>
        ) : null}
        {c.zoonotic_suspicion ? (
          <Badge variant="warning">
            <Biohazard /> Posible zoonosis
          </Badge>
        ) : null}
        <Badge variant={c.vet_notified ? "success" : "outline"}>{c.vet_notified ? `Veterinario notificado${c.vet_name ? ` · ${c.vet_name}` : ""}` : "Veterinario no notificado"}</Badge>
      </div>

      {open && (flags.length || c.severity === "critical") && !c.vet_notified ? (
        <div role="alert" className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-semibold text-destructive">Priorizar la evaluación de un profesional veterinario</p>
          <p className="mt-1 text-muted-foreground">
            {flags.length ? `Signos de alarma: ${flags.map((f) => f.label.toLowerCase()).join(", ")}. ` : ""}
            No demores la consulta por completar registros: podés actualizar este caso después.
          </p>
          {flags.some((f) => f.zoonotic) ? <p className="mt-1 font-medium">Posible riesgo para personas: evitá el contacto directo sin protección.</p> : null}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="grid content-start gap-4 xl:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Descripción</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ["Animal / grupo", subject],
                    ["Especie", c.species?.name ?? "—"],
                    ["Establecimiento", c.establishments ? <Link key="e" href={`/establishments/${c.establishments.id}`} className="hover:text-primary">{c.establishments.name}</Link> : "—"],
                    ["Responsable", c.assigned_to ? memberName(members, c.assigned_to) : "Sin asignar"],
                  ] as [string, React.ReactNode][]
                ).map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                    <dd className="truncate text-sm">{v}</dd>
                  </div>
                ))}
              </dl>
              {c.signs.length ? (
                <div className="flex flex-wrap gap-1">
                  {c.signs.map((s) => (
                    <Badge key={s} variant="outline">
                      {s}
                    </Badge>
                  ))}
                </div>
              ) : null}
              {c.description ? <p className="whitespace-pre-wrap text-sm">{c.description}</p> : null}
              {c.resolution ? (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                  <p className="text-xs text-muted-foreground">Resolución {c.resolved_at ? `· ${formatDateTime(c.resolved_at, tz)}` : ""}</p>
                  <p className="whitespace-pre-wrap text-sm">{c.resolution}</p>
                </div>
              ) : null}
              {c.inspection_id ? (
                <Link href={`/inspections/${c.inspection_id}`} className="text-sm text-primary hover:underline">
                  Ver inspección de origen
                </Link>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Bitácora del caso</CardTitle>
                <CardDescription>Las entradas no se editan ni se borran: cada cambio queda registrado.</CardDescription>
              </div>
            </CardHeader>
            <CardContent className="grid gap-5">
              <ol className="relative grid gap-4 border-l border-border pl-5">
                {timeline.map((t, idx) => (
                  <li key={idx} className="relative">
                    <span className={`absolute -left-[25px] top-1.5 size-2.5 rounded-full ${t.kind === "inspection" ? "bg-sky-400" : t.kind === "created" ? "bg-primary" : "bg-muted-foreground"}`} aria-hidden />
                    <p className="text-sm font-medium">
                      {t.href ? (
                        <Link href={t.href} className="hover:text-primary">
                          {t.title}
                        </Link>
                      ) : (
                        t.title
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(t.at, tz)}
                      {t.author ? ` · ${t.author}` : ""}
                    </p>
                    {t.body ? <p className="mt-1 whitespace-pre-wrap text-sm">{t.body}</p> : null}
                  </li>
                ))}
              </ol>
              {writer ? <IncidentUpdateForm id={c.id} /> : null}
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-4">
          {writer ? (
            <Card>
              <CardHeader>
                <CardTitle>Estado</CardTitle>
              </CardHeader>
              <CardContent>
                <IncidentStatusForm id={c.id} status={c.status} />
              </CardContent>
            </Card>
          ) : null}
          {writer ? (
            <Card>
              <CardHeader>
                <CardTitle>Gestión</CardTitle>
              </CardHeader>
              <CardContent>
                <IncidentFlagsForm
                  id={c.id}
                  members={members}
                  initial={{
                    assigned_to: c.assigned_to,
                    severity: c.severity,
                    suspected_outbreak: c.suspected_outbreak,
                    zoonotic_suspicion: c.zoonotic_suspicion,
                    vet_notified: c.vet_notified,
                    vet_name: c.vet_name,
                  }}
                />
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Fotos y documentos</CardTitle>
              {writer ? <UploadButton entityType="incident" entityId={c.id} capture accept="image/*,application/pdf" label="Agregar" /> : null}
            </CardHeader>
            <CardContent>
              {attachments.length ? (
                <Gallery
                  canDelete={can(ctx.role, "records:void")}
                  items={attachments.map((a) => ({
                    id: a.id,
                    url: urls.get(a.storage_path) ?? null,
                    file_name: a.file_name,
                    kind: a.kind,
                    caption: a.caption,
                    created: formatDateTime(a.created_at, tz),
                    size: `${Math.max(1, Math.round(a.size_bytes / 1024))} KB`,
                  }))}
                />
              ) : (
                <p className="text-sm text-muted-foreground">Sin adjuntos.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
