import Link from "next/link";
import type { Metadata } from "next";
import { ClipboardCheck, ListChecks, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { isIsoDate } from "@/lib/dates";
import { formatDateTime } from "@/lib/format";
import { GENERAL_STATE, INSPECTION_KIND } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { getEstablishments, getMembers, memberName } from "@/server/lookups";
import type { Inspection } from "@/types/domain";

export const metadata: Metadata = { title: "Inspecciones" };

const PAGE_SIZE = 40;
const UUID_RE = /^[0-9a-f-]{36}$/i;

type Row = Pick<Inspection, "id" | "kind" | "performed_at" | "inspector_id" | "general_state" | "group_label" | "group_size" | "follow_up_required" | "clinical_signs" | "session_id" | "voided_at" | "checklist"> & {
  animals: { id: string; code: string; name: string | null } | null;
  establishments: { name: string } | null;
};

export default async function InspectionsPage({ searchParams }: PageProps<"/inspections">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const f = {
    kind: ["individual", "group", "biosecurity"].includes(str("kind")) ? str("kind") : "",
    establishment: UUID_RE.test(str("establishment")) ? str("establishment") : "",
    inspector: UUID_RE.test(str("inspector")) ? str("inspector") : "",
    session: UUID_RE.test(str("session")) ? str("session") : "",
    from: isIsoDate(str("from")) ? str("from") : "",
    to: isIsoDate(str("to")) ? str("to") : "",
    follow: str("follow") === "1" ? "1" : "",
    voided: str("voided") === "1" ? "1" : "",
  };
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));

  let q = ctx.supabase
    .from("inspections")
    .select("id, kind, performed_at, inspector_id, general_state, group_label, group_size, follow_up_required, clinical_signs, session_id, voided_at, checklist, animals(id, code, name), establishments(name)", { count: "exact" })
    .eq("org_id", ctx.org.id);
  if (!f.voided) q = q.is("voided_at", null);
  if (f.kind) q = q.eq("kind", f.kind);
  if (f.establishment) q = q.eq("establishment_id", f.establishment);
  if (f.inspector) q = q.eq("inspector_id", f.inspector);
  if (f.session) q = q.eq("session_id", f.session);
  if (f.from) q = q.gte("performed_at", `${f.from}T00:00:00`);
  if (f.to) q = q.lte("performed_at", `${f.to}T23:59:59`);
  if (f.follow) q = q.eq("follow_up_required", true);
  const [{ data, count, error }, establishments, members] = await Promise.all([
    q.order("performed_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    getEstablishments(ctx),
    getMembers(ctx),
  ]);
  if (error) throw error;
  const rows = (data ?? []) as unknown as Row[];
  const writer = can(ctx.role, "records:create");
  const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as Record<string, string>;

  return (
    <>
      <PageHeader
        eyebrow="Campo"
        title="Inspecciones"
        description={f.session ? "Inspecciones de una jornada de trabajo." : "Inspecciones individuales, por lote y de bioseguridad."}
        actions={
          writer ? (
            <>
              <Button asChild variant="outline">
                <Link href="/inspections/new?session=new">
                  <ListChecks /> Iniciar jornada
                </Link>
              </Button>
              <Button asChild>
                <Link href="/inspections/new">
                  <Plus /> Nueva inspección
                </Link>
              </Button>
            </>
          ) : null
        }
      />

      <FilterForm action="/inspections" className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
        <NativeSelect name="kind" defaultValue={f.kind} aria-label="Tipo">
          <option value="">Todos los tipos</option>
          {Object.entries(INSPECTION_KIND).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="establishment" defaultValue={f.establishment} aria-label="Establecimiento">
          <option value="">Todos los establecimientos</option>
          {establishments.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="inspector" defaultValue={f.inspector} aria-label="Inspector">
          <option value="">Todo el equipo</option>
          {members.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.full_name ?? m.email}
            </option>
          ))}
        </NativeSelect>
        <Input type="date" name="from" defaultValue={f.from} aria-label="Desde" />
        <Input type="date" name="to" defaultValue={f.to} aria-label="Hasta" />
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <input type="checkbox" name="follow" value="1" defaultChecked={Boolean(f.follow)} className="size-4 accent-[var(--primary)]" /> Seguimiento
          </label>
          {f.session ? <input type="hidden" name="session" value={f.session} /> : null}
          <Button type="submit" size="sm" variant="secondary">
            Aplicar
          </Button>
        </div>
      </FilterForm>

      {rows.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="Sin inspecciones"
          description="Registrá inspecciones desde el celular, incluso sin conexión."
          action={
            writer ? (
              <Button asChild>
                <Link href="/inspections/new">Nueva inspección</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="gap-0 py-0">
          <ul className="stagger divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/inspections/${r.id}`} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm transition-colors hover:bg-accent/30 sm:px-5", r.voided_at && "opacity-60")}>
                  <span className="w-36 shrink-0 text-xs text-muted-foreground tabular">{formatDateTime(r.performed_at, ctx.org.timezone)}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate font-medium", r.voided_at && "line-through")}>
                      {r.animals ? (r.animals.name ?? r.animals.code) : r.kind === "group" ? `${r.group_label}${r.group_size ? ` (${r.group_size})` : ""}` : (r.group_label ?? "Inspección de bioseguridad")}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {INSPECTION_KIND[r.kind]} · {r.establishments?.name ?? "Sin establecimiento"} · {memberName(members, r.inspector_id)}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1">
                    {r.voided_at ? <Badge variant="destructive">Anulada</Badge> : null}
                    {r.general_state ? <Badge variant={GENERAL_STATE[r.general_state].variant}>{GENERAL_STATE[r.general_state].label}</Badge> : null}
                    {r.clinical_signs.length ? <Badge variant="outline">{r.clinical_signs.length} signo(s)</Badge> : null}
                    {r.follow_up_required ? <Badge variant="warning">Seguimiento</Badge> : null}
                    {r.session_id && !f.session ? <Badge variant="secondary">Jornada</Badge> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/inspections" params={params} />
          </div>
        </Card>
      )}
      {!f.voided && can(ctx.role, "records:void") ? (
        <p className="mt-3 text-xs text-muted-foreground">
          <Link href={`/inspections?${new URLSearchParams({ ...params, voided: "1" })}`} className="underline-offset-2 hover:underline">
            Incluir anuladas
          </Link>
        </p>
      ) : null}
    </>
  );
}
