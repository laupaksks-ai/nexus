import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileDown, MapPin, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { BIOSECURITY_CHECKLIST, checklistScore } from "@/lib/biosecurity";
import { detectRedFlags } from "@/lib/clinical";
import { formatDate, formatDateTime } from "@/lib/format";
import { BEHAVIOR, FEEDING, GENERAL_STATE, INSPECTION_KIND } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { uuid } from "@/lib/validation/schemas";
import { VoidedNotice } from "@/modules/animals/tabs/records";
import { Gallery } from "@/modules/attachments/gallery";
import { UploadButton } from "@/modules/attachments/upload-button";
import { VoidRecordButton } from "@/modules/health/health-forms";
import { InspectionComparison } from "@/modules/inspections/comparison";
import { getMembers, memberName } from "@/server/lookups";
import { signedUrls } from "@/server/storage";
import type { Attachment, Inspection } from "@/types/domain";

export const metadata: Metadata = { title: "Inspección" };

export default async function InspectionPage({ params }: PageProps<"/inspections/[id]">) {
  const ctx = await requireOrg();
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const { data } = await ctx.supabase
    .from("inspections")
    .select("*, animals(id, code, name), establishments(id, name), species(name)")
    .eq("org_id", ctx.org.id)
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  const i = data as Inspection & {
    animals: { id: string; code: string; name: string | null } | null;
    establishments: { id: string; name: string } | null;
    species: { name: string } | null;
  };
  const tz = ctx.org.timezone;
  const [members, attRes, history, incidentsRes] = await Promise.all([
    getMembers(ctx),
    ctx.supabase.from("attachments").select("*").eq("org_id", ctx.org.id).eq("entity_type", "inspection").eq("entity_id", id).order("created_at"),
    i.animal_id
      ? ctx.supabase.from("inspections").select("*").eq("org_id", ctx.org.id).eq("animal_id", i.animal_id).lte("performed_at", i.performed_at).order("performed_at", { ascending: false }).limit(6)
      : Promise.resolve({ data: [] }),
    ctx.supabase.from("incidents").select("id, code, title").eq("org_id", ctx.org.id).eq("inspection_id", id),
  ]);
  const attachments = (attRes.data ?? []) as Attachment[];
  const urls = await signedUrls(ctx, attachments.map((a) => a.storage_path));
  const voided = Boolean(i.voided_at);
  const flags = detectRedFlags(`${i.observations ?? ""}\n${i.lesions ?? ""}`, i.clinical_signs, i.temperature_c);
  const subject = i.animals ? (i.animals.name ?? i.animals.code) : i.kind === "group" ? (i.group_label ?? "Grupo") : (i.group_label ?? "Bioseguridad");
  const score = i.kind === "biosecurity" ? checklistScore(i.checklist) : null;
  const writer = can(ctx.role, "records:create") && !voided;
  const showPrecise = can(ctx.role, "map:precise");

  return (
    <>
      <PageHeader
        eyebrow={`Inspección ${INSPECTION_KIND[i.kind].toLowerCase()}`}
        title={subject}
        description={`${formatDateTime(i.performed_at, tz)} · ${memberName(members, i.inspector_id)}${i.establishments ? ` · ${i.establishments.name}` : ""}`}
        actions={
          <>
            {writer ? (
              <Button asChild variant="outline">
                <Link href={`/incidents/new?inspection=${i.id}${i.animal_id ? `&animal=${i.animal_id}` : ""}`}>
                  <ShieldAlert /> Registrar caso
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <a href={`/api/reports/inspection?id=${i.id}`} target="_blank" rel="noreferrer">
                <FileDown /> PDF
              </a>
            </Button>
            {!voided && can(ctx.role, "records:void") ? <VoidRecordButton table="inspections" id={i.id} label="Anular inspección" /> : null}
          </>
        }
      />
      <VoidedNotice voidedAt={i.voided_at} reason={i.void_reason} tz={tz} />
      {flags.length && !voided ? (
        <div role="alert" className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <p className="font-semibold text-destructive">Signos de alarma registrados — priorizar evaluación veterinaria</p>
          <ul className="mt-1 list-disc pl-5">
            {flags.map((f) => (
              <li key={f.key}>{f.label}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-2 grid gap-4 xl:grid-cols-3">
        <Card className={cn("xl:col-span-2", voided && "opacity-70")}>
          <CardHeader>
            <CardTitle>Registro</CardTitle>
            <div className="flex flex-wrap gap-1">
              {i.general_state ? <Badge variant={GENERAL_STATE[i.general_state].variant}>Estado {GENERAL_STATE[i.general_state].label.toLowerCase()}</Badge> : null}
              {i.follow_up_required ? <Badge variant="warning">Seguimiento {i.follow_up_date ? formatDate(i.follow_up_date) : ""}</Badge> : null}
            </div>
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ["Animal / grupo", i.animals ? <Link key="a" href={`/animals/${i.animals.id}`} className="text-primary hover:underline">{subject}</Link> : subject],
                  ["Especie", i.species?.name ?? "—"],
                  ["Cantidad", i.group_size ?? (i.animal_id ? 1 : "—")],
                  ["Establecimiento", i.establishments ? <Link key="e" href={`/establishments/${i.establishments.id}`} className="hover:text-primary">{i.establishments.name}</Link> : "—"],
                  ["Condición corporal", i.body_condition != null ? `${i.body_condition} / 5` : "—"],
                  ["Temperatura", i.temperature_c != null ? `${i.temperature_c} °C` : "—"],
                  ["Comportamiento", i.behavior ? BEHAVIOR[i.behavior] : "—"],
                  ["Alimentación", i.feeding ? FEEDING[i.feeding] : "—"],
                ] as [string, React.ReactNode][]
              ).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="truncate text-sm">{v}</dd>
                </div>
              ))}
            </dl>
            {i.clinical_signs.length ? (
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Signos observados</p>
                <div className="flex flex-wrap gap-1">
                  {i.clinical_signs.map((s) => (
                    <Badge key={s} variant="outline">
                      {s}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}
            {[
              ["Lesiones", i.lesions],
              ["Observaciones", i.observations],
              ["Acciones realizadas", i.actions_taken],
            ].map(([k, v]) =>
              v ? (
                <div key={k}>
                  <p className="text-xs text-muted-foreground">{k}</p>
                  <p className="whitespace-pre-wrap text-sm">{v}</p>
                </div>
              ) : null,
            )}
            {i.latitude != null ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <MapPin className="size-3.5" /> {showPrecise ? `GPS: ${i.latitude}, ${i.longitude}` : "Ubicación GPS registrada (precisión reservada)"}
              </p>
            ) : null}
          </CardContent>
        </Card>

        <div className="grid content-start gap-4">
          {incidentsRes.data?.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Casos vinculados</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1 text-sm">
                {incidentsRes.data.map((c) => (
                  <Link key={c.id} href={`/incidents/${c.id}`} className="hover:text-primary">
                    <span className="font-mono text-xs text-muted-foreground">{c.code}</span> {c.title}
                  </Link>
                ))}
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Fotos y documentos</CardTitle>
              {writer ? <UploadButton entityType="inspection" entityId={i.id} capture accept="image/*" label="Agregar" /> : null}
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

        {score ? (
          <Card className="xl:col-span-3">
            <CardHeader>
              <div>
                <CardTitle>Lista de verificación de bioseguridad</CardTitle>
                <CardDescription>
                  {score.ok} cumplen · {score.fail} no cumplen · {score.applicable} aplicables
                </CardDescription>
              </div>
              {score.pct != null ? <Badge variant={score.pct >= 80 ? "success" : score.pct >= 50 ? "warning" : "destructive"}>{score.pct}%</Badge> : null}
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
              {BIOSECURITY_CHECKLIST.map((sec) => (
                <div key={sec.key}>
                  <p className="mb-1 text-xs font-medium uppercase tracking-[0.12em] text-muted-foreground">{sec.title}</p>
                  <ul className="grid gap-1 text-sm">
                    {sec.items.map((it) => {
                      const v = i.checklist[it.key];
                      return (
                        <li key={it.key} className="flex items-start justify-between gap-3">
                          <span>{it.label}</span>
                          <Badge variant={v === "ok" ? "success" : v === "fail" ? "destructive" : "secondary"}>{v === "ok" ? "Cumple" : v === "fail" ? "No cumple" : v === "na" ? "N/A" : "—"}</Badge>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}

        {i.animal_id && (history.data?.length ?? 0) > 1 ? (
          <Card className="xl:col-span-3">
            <CardHeader>
              <div>
                <CardTitle>Comparación con inspecciones anteriores</CardTitle>
                <CardDescription>Hasta esta inspección inclusive.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <InspectionComparison inspections={(history.data ?? []) as Inspection[]} tz={tz} />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}
