import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatDate, formatDateTime } from "@/lib/format";
import { BEHAVIOR, FEEDING, GENERAL_STATE, HEALTH_EVENT_KIND, INCIDENT_STATUS, INSPECTION_KIND, SEVERITY } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { VoidRecordButton } from "@/modules/health/health-forms";
import type { AnimalNote, HealthEvent, Incident, Inspection } from "@/types/domain";

/** Bloque "Anulado" visible: el registro sigue en el historial. */
export function VoidedNotice({ voidedAt, reason, tz }: { voidedAt: string | null; reason: string | null; tz?: string }) {
  if (!voidedAt) return null;
  return (
    <p className="mt-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive">
      Anulado el {formatDateTime(voidedAt, tz)} — {reason}
    </p>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{value}</dd>
    </div>
  );
}

export function HealthEventCard({ e, names, canVoid, tz }: { e: HealthEvent; names: (id: string | null) => string; canVoid: boolean; tz?: string }) {
  const voided = Boolean(e.voided_at);
  return (
    <article className={cn("rounded-xl border border-border p-4", voided && "opacity-70")}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={cn("font-medium", voided && "line-through")}>
            {HEALTH_EVENT_KIND[e.kind].split(" (")[0]}
            {e.product ? ` — ${e.product}` : ""}
          </p>
          <p className="text-xs text-muted-foreground">
            {formatDate(e.event_date)} · cargado por {names(e.created_by)}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {e.next_due_date && !voided ? <Badge variant="info">Próxima: {formatDate(e.next_due_date)}</Badge> : null}
          {voided ? <Badge variant="destructive">Anulado</Badge> : canVoid ? <VoidRecordButton table="health_events" id={e.id} /> : null}
        </div>
      </header>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Dosis indicada" value={e.dose} />
        <Field label="Vía" value={e.route} />
        <Field label="Lote" value={e.batch} />
        <Field label={e.kind === "treatment" ? "Indicado por" : "Profesional"} value={e.prescribed_by} />
        <Field label="Aplicado por" value={e.administered_by} />
      </dl>
      {e.notes ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{e.notes}</p> : null}
      <VoidedNotice voidedAt={e.voided_at} reason={e.void_reason} tz={tz} />
    </article>
  );
}

export function InspectionCard({ i, names, canVoid, tz }: { i: Inspection; names: (id: string | null) => string; canVoid: boolean; tz?: string }) {
  const voided = Boolean(i.voided_at);
  const state = i.general_state ? GENERAL_STATE[i.general_state] : null;
  return (
    <article className={cn("rounded-xl border border-border p-4", voided && "opacity-70")}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link href={`/inspections/${i.id}`} className={cn("font-medium hover:text-primary", voided && "line-through")}>
            Inspección {INSPECTION_KIND[i.kind].toLowerCase()}
          </Link>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(i.performed_at, tz)} · {names(i.inspector_id)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {state ? <Badge variant={state.variant}>Estado {state.label.toLowerCase()}</Badge> : null}
          {i.follow_up_required ? <Badge variant="warning">Requiere seguimiento</Badge> : null}
          {voided ? <Badge variant="destructive">Anulada</Badge> : canVoid ? <VoidRecordButton table="inspections" id={i.id} /> : null}
        </div>
      </header>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Condición corporal" value={i.body_condition != null ? `${i.body_condition} / 5` : null} />
        <Field label="Temperatura" value={i.temperature_c != null ? `${i.temperature_c} °C` : null} />
        <Field label="Comportamiento" value={i.behavior ? BEHAVIOR[i.behavior] : null} />
        <Field label="Alimentación" value={i.feeding ? FEEDING[i.feeding] : null} />
      </dl>
      {i.clinical_signs.length ? (
        <div className="mt-3 flex flex-wrap gap-1">
          {i.clinical_signs.map((s) => (
            <Badge key={s} variant="outline">
              {s}
            </Badge>
          ))}
        </div>
      ) : null}
      {i.lesions ? <p className="mt-3 text-sm"><span className="text-muted-foreground">Lesiones: </span>{i.lesions}</p> : null}
      {i.observations ? <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{i.observations}</p> : null}
      {i.actions_taken ? <p className="mt-2 text-sm"><span className="text-muted-foreground">Acciones: </span>{i.actions_taken}</p> : null}
      <VoidedNotice voidedAt={i.voided_at} reason={i.void_reason} tz={tz} />
    </article>
  );
}

export function IncidentRow({ i }: { i: Incident }) {
  return (
    <Link href={`/incidents/${i.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border p-3 text-sm transition-colors hover:border-primary/40">
      <span className="font-mono text-xs text-muted-foreground">{i.code}</span>
      <span className="min-w-0 flex-1 truncate font-medium">{i.title}</span>
      {i.suspected_outbreak ? <Badge variant="destructive">Sospecha de brote</Badge> : null}
      <Badge variant={SEVERITY[i.severity].variant}>{SEVERITY[i.severity].label}</Badge>
      <Badge variant={INCIDENT_STATUS[i.status].variant}>{INCIDENT_STATUS[i.status].label}</Badge>
      <span className="text-xs text-muted-foreground">{formatDate(i.occurred_at)}</span>
    </Link>
  );
}

export function NoteCard({ n, names, canVoid, tz }: { n: AnimalNote; names: (id: string | null) => string; canVoid: boolean; tz?: string }) {
  const voided = Boolean(n.voided_at);
  return (
    <article className={cn("rounded-xl border p-4", n.is_concern && !voided ? "border-warning/40 bg-warning/5" : "border-border", voided && "opacity-70")}>
      <header className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {formatDateTime(n.created_at, tz)} · {names(n.author_id)}
        </span>
        <span className="flex items-center gap-1">
          {n.is_concern ? <Badge variant="warning">Preocupante</Badge> : null}
          {voided ? <Badge variant="destructive">Anulada</Badge> : canVoid ? <VoidRecordButton table="animal_notes" id={n.id} /> : null}
        </span>
      </header>
      <p className={cn("mt-2 whitespace-pre-wrap text-sm", voided && "line-through")}>{n.body}</p>
      <VoidedNotice voidedAt={n.voided_at} reason={n.void_reason} tz={tz} />
    </article>
  );
}
