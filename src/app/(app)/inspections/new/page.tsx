import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { requireOrg } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";
import { InspectionForm } from "@/modules/inspections/inspection-form";
import type { AnimalOption } from "@/modules/inspections/actions";
import { getEstablishments, getSpecies } from "@/server/lookups";

export const metadata: Metadata = { title: "Nueva inspección" };

export default async function NewInspectionPage({ searchParams }: PageProps<"/inspections/new">) {
  const ctx = await requireOrg("records:create");
  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  // Iniciar una jornada: genera el identificador de sesión y lo fija en la URL.
  if (str("session") === "new") {
    const qs = new URLSearchParams();
    qs.set("session", crypto.randomUUID());
    if (uuid.safeParse(str("establishment")).success) qs.set("establishment", str("establishment"));
    if (str("kind")) qs.set("kind", str("kind"));
    redirect(`/inspections/new?${qs}`);
  }
  const sessionId = uuid.safeParse(str("session")).success ? str("session") : null;
  const establishmentId = uuid.safeParse(str("establishment")).success ? str("establishment") : null;
  const kind = (["individual", "group", "biosecurity"] as const).find((k) => k === str("kind")) ?? "individual";

  let initialAnimal: AnimalOption | null = null;
  if (uuid.safeParse(str("animal")).success) {
    const { data } = await ctx.supabase
      .from("animals")
      .select("id, code, name, species_id, establishment_id, tag_number, health_status, species(name)")
      .eq("org_id", ctx.org.id)
      .eq("id", str("animal"))
      .is("archived_at", null)
      .maybeSingle();
    if (data) {
      const { species, ...a } = data as unknown as Omit<AnimalOption, "species_name"> & { species: { name: string } | null };
      initialAnimal = { ...a, species_name: species?.name ?? "" };
    }
  }
  const [species, establishments] = await Promise.all([getSpecies(ctx), getEstablishments(ctx)]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow={sessionId ? "Jornada de inspección" : "Campo"}
        title="Nueva inspección"
        description={sessionId ? "Cargá varios animales seguidos: el establecimiento y la jornada se mantienen entre inspecciones." : "Funciona sin conexión: si no hay señal, se guarda en el dispositivo y se envía después."}
      />
      <InspectionForm
        orgId={ctx.org.id}
        species={species.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }))}
        establishments={establishments.filter((e) => e.active).map((e) => ({ id: e.id, name: e.name }))}
        initialAnimal={initialAnimal}
        initialEstablishment={establishmentId}
        sessionId={sessionId}
        initialKind={kind}
      />
    </div>
  );
}
