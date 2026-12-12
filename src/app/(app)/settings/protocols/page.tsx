import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { PROTOCOL_KIND } from "@/lib/labels";
import { GenerateTasksButton, ProtocolDialog, ProtocolStatusButton, ValidateProtocolDialog } from "@/modules/protocols/protocol-forms";
import { getSpecies } from "@/server/lookups";
import type { Protocol } from "@/types/domain";

export const metadata: Metadata = { title: "Protocolos sanitarios" };

const STATUS = { draft: { label: "Borrador", variant: "warning" }, validated: { label: "Validado", variant: "success" }, archived: { label: "Archivado", variant: "secondary" } } as const;

function ageRange(p: Protocol) {
  const fmt = (d: number) => (d >= 365 && d % 365 === 0 ? `${d / 365} año${d === 365 ? "" : "s"}` : d >= 30 && d % 30 === 0 ? `${d / 30} meses` : `${d} días`);
  if (!p.min_age_days && p.max_age_days == null) return "Todas las edades";
  if (p.max_age_days == null) return `Desde ${fmt(p.min_age_days)}`;
  return `${fmt(p.min_age_days)} a ${fmt(p.max_age_days)}`;
}

export default async function ProtocolsPage() {
  const ctx = await requireOrg();
  const [{ data, error }, species, counts] = await Promise.all([
    ctx.supabase.from("protocols").select("*").eq("org_id", ctx.org.id).order("status").order("name"),
    getSpecies(ctx),
    ctx.supabase.from("tasks").select("protocol_id").eq("org_id", ctx.org.id).eq("status", "pending").not("protocol_id", "is", null).limit(5000),
  ]);
  if (error) throw error;
  const protocols = (data ?? []) as Protocol[];
  const pendingBy = new Map<string, number>();
  for (const t of counts.data ?? []) pendingBy.set(t.protocol_id as string, (pendingBy.get(t.protocol_id as string) ?? 0) + 1);
  const speciesName = new Map(species.map((s) => [s.id, s.name]));
  const manage = can(ctx.role, "protocols:manage");
  const validate = can(ctx.role, "protocols:validate");
  const activeSpecies = species.filter((s) => s.active);

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Protocolos sanitarios</CardTitle>
            <CardDescription>
              Esquemas de vacunación, desparasitación y controles por especie, edad y contexto. VETGUARD no propone esquemas ni productos: cada protocolo debe ser definido y
              validado por un profesional veterinario antes de generar tareas.
            </CardDescription>
          </div>
          {manage ? <ProtocolDialog species={activeSpecies} /> : null}
        </CardHeader>
      </Card>
      {protocols.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Sin protocolos" description="Cargá el primer esquema indicado por el profesional veterinario de la organización." />
      ) : (
        protocols.map((p) => (
          <Card key={p.id} className={p.status === "archived" ? "opacity-70" : undefined}>
            <CardContent className="grid gap-3 pt-6">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {p.name}
                    <Badge variant={STATUS[p.status].variant}>{STATUS[p.status].label}</Badge>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {speciesName.get(p.species_id) ?? "Especie"} · {PROTOCOL_KIND[p.kind]} · cada {p.interval_days} días · {ageRange(p)}
                    {p.context ? ` · ${p.context}` : ""}
                  </p>
                  {p.product_hint ? <p className="text-sm">Producto indicado: {p.product_hint}</p> : null}
                  {p.description ? <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{p.description}</p> : null}
                  {p.status === "validated" ? (
                    <p className="mt-1 text-xs text-emerald-300">
                      Validado por {p.validated_by_name} (mat. {p.validated_license}) · {p.validated_at ? formatDateTime(p.validated_at, ctx.org.timezone) : ""}
                    </p>
                  ) : null}
                  {pendingBy.get(p.id) ? <p className="mt-1 text-xs text-muted-foreground">{pendingBy.get(p.id)} tareas pendientes generadas.</p> : null}
                </div>
                {manage ? (
                  <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                    {p.status === "validated" ? <GenerateTasksButton id={p.id} /> : null}
                    {p.status === "draft" && validate ? <ValidateProtocolDialog id={p.id} /> : null}
                    {p.status !== "archived" ? <ProtocolDialog protocol={p} species={activeSpecies} /> : null}
                    {p.status === "archived" ? <ProtocolStatusButton id={p.id} to="draft" /> : <ProtocolStatusButton id={p.id} to="archived" />}
                  </div>
                ) : null}
              </div>
              {p.status === "draft" && manage && !validate ? <p className="text-xs text-muted-foreground">Un administrador debe registrar la validación veterinaria.</p> : null}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
