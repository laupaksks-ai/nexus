import Link from "next/link";
import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { URGENCY } from "@/lib/labels";
import { uuid } from "@/lib/validation/schemas";
import { IntelligenceConsole } from "@/modules/intelligence/intelligence-console";
import { getAnimalOption } from "@/server/animals";
import { aiConfigured, aiProvider } from "@/server/intelligence";
import type { Urgency } from "@/types/domain";

export const metadata: Metadata = { title: "VETGUARD Intelligence" };

export default async function IntelligencePage({ searchParams }: PageProps<"/intelligence">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  let animalId = uuid.safeParse(str("animal")).success ? str("animal") : "";
  let initialText = "";
  if (uuid.safeParse(str("incident")).success) {
    const { data: inc } = await ctx.supabase.from("incidents").select("title, description, signs, animal_id").eq("org_id", ctx.org.id).eq("id", str("incident")).maybeSingle();
    if (inc) {
      initialText = [inc.title, inc.description, inc.signs?.length ? `Signos: ${inc.signs.join(", ")}.` : ""].filter(Boolean).join("\n").slice(0, 6000);
      animalId ||= inc.animal_id ?? "";
    }
  }
  const [initialAnimal, history] = await Promise.all([
    getAnimalOption(ctx, animalId),
    ctx.supabase
      .from("ai_analyses")
      .select("id, created_at, urgency, input_text, result, incident_id, animals(code, name)")
      .eq("org_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  const canUse = can(ctx.role, "ai:use");

  return (
    <>
      <PageHeader
        eyebrow="Inteligencia sanitaria"
        title="VETGUARD Intelligence"
        description="Describí lo que observás (texto, voz o fotos). Te ayuda a ordenar los signos, identificar riesgos y medidas de bioseguridad, y a decidir cuándo consultar a un profesional veterinario."
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        {canUse ? (
          <div className="grid content-start gap-4">
            {aiProvider() === "gemini" ? (
              <p role="note" className="rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
                Modo de prueba gratuito (Google Gemini). En este plan, Google puede usar lo que se envía para mejorar sus productos: no cargues datos reales de clientes ni de personas.
              </p>
            ) : null}
            <IntelligenceConsole configured={aiConfigured()} initialAnimal={initialAnimal} initialText={initialText} canCreateIncident={can(ctx.role, "records:create")} />
          </div>
        ) : (
          <Card>
            <CardContent className="pt-6 text-sm text-muted-foreground">Tu rol (Consulta) permite ver los análisis guardados, pero no realizar nuevos.</CardContent>
          </Card>
        )}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Análisis recientes</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {(history.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Todavía no hay análisis.</p> : null}
            {(history.data ?? []).map((h) => {
              const r = h.result as { suggested_title?: string };
              const a = h.animals as unknown as { code: string; name: string | null } | null;
              return (
                <Link key={h.id} href={`/intelligence/${h.id}`} className="grid gap-1 rounded-lg border border-border p-3 transition-colors hover:bg-secondary/40">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={URGENCY[h.urgency as Urgency].variant}>{URGENCY[h.urgency as Urgency].label}</Badge>
                    <span className="text-xs text-muted-foreground">{formatDateTime(h.created_at, ctx.org.timezone)}</span>
                  </div>
                  <p className="line-clamp-2 text-sm">{r.suggested_title ?? h.input_text}</p>
                  {a ? <p className="text-xs text-muted-foreground">{a.name ?? a.code}</p> : null}
                </Link>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
