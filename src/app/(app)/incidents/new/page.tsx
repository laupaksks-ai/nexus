import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { GENERAL_STATE } from "@/lib/labels";
import { uuid } from "@/lib/validation/schemas";
import { IncidentForm, type IncidentDefaults } from "@/modules/incidents/incident-form";
import { getAnimalOption } from "@/server/animals";
import { getEstablishments, getSpecies } from "@/server/lookups";
import type { Severity } from "@/types/domain";

export const metadata: Metadata = { title: "Registrar caso" };

export default async function NewIncidentPage({ searchParams }: PageProps<"/incidents/new">) {
  const ctx = await requireOrg("records:create");
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const defaults: IncidentDefaults = {};
  let animalId = str("animal");

  // Desde una inspección: precarga signos y observaciones.
  if (uuid.safeParse(str("inspection")).success) {
    const { data: insp } = await ctx.supabase
      .from("inspections")
      .select("id, animal_id, clinical_signs, observations, lesions, general_state, performed_at")
      .eq("org_id", ctx.org.id)
      .eq("id", str("inspection"))
      .maybeSingle();
    if (insp) {
      defaults.inspection_id = insp.id;
      defaults.source = "inspection";
      defaults.signs = insp.clinical_signs ?? [];
      defaults.description = [insp.observations, insp.lesions ? `Lesiones: ${insp.lesions}` : null, insp.general_state ? `Estado general: ${GENERAL_STATE[insp.general_state]?.label}` : null].filter(Boolean).join("\n");
      animalId ||= insp.animal_id ?? "";
    }
  }
  // Desde VETGUARD Intelligence: precarga el análisis (signos observados y urgencia).
  if (uuid.safeParse(str("analysis")).success) {
    const { data: an } = await ctx.supabase.from("ai_analyses").select("id, animal_id, input_text, result, urgency").eq("org_id", ctx.org.id).eq("id", str("analysis")).maybeSingle();
    if (an) {
      const r = (an.result ?? {}) as { summary?: string; observed_signs?: string[]; suggested_title?: string };
      defaults.ai_analysis_id = an.id;
      defaults.source = "intelligence";
      defaults.title = r.suggested_title?.slice(0, 160);
      defaults.signs = (r.observed_signs ?? []).map((s) => s.toLowerCase().slice(0, 80)).slice(0, 20);
      defaults.description = an.input_text;
      defaults.severity = an.urgency === "emergency" ? "critical" : an.urgency === "urgent" ? "high" : an.urgency === "priority" ? "moderate" : "low";
      animalId ||= an.animal_id ?? "";
    }
  }
  const sev = str("severity") as Severity;
  if (["low", "moderate", "high", "critical"].includes(sev)) defaults.severity = sev;
  if (str("outbreak") === "1") defaults.suspected_outbreak = true;

  const [initialAnimal, species, establishments] = await Promise.all([getAnimalOption(ctx, animalId), getSpecies(ctx), getEstablishments(ctx)]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Casos" title="Registrar caso" description="Registrá lo observado. Si hay signos graves, contactá primero al profesional veterinario: el registro puede completarse después." />
      <IncidentForm
        orgId={ctx.org.id}
        species={species.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }))}
        establishments={establishments.filter((e) => e.active).map((e) => ({ id: e.id, name: e.name }))}
        initialAnimal={initialAnimal}
        defaults={defaults}
      />
    </div>
  );
}
