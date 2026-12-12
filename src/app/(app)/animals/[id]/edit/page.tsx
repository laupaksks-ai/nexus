import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { animalLabel } from "@/lib/labels";
import { AnimalForm } from "@/modules/animals/animal-form";
import { getEstablishments, getMembers, getSpecies } from "@/server/lookups";
import { uuid } from "@/lib/validation/schemas";
import type { Animal } from "@/types/domain";

export const metadata: Metadata = { title: "Editar animal" };

export default async function EditAnimalPage({ params }: PageProps<"/animals/[id]/edit">) {
  const ctx = await requireOrg("animals:write");
  const { id } = await params;
  if (!uuid.safeParse(id).success) notFound();
  const [{ data }, species, establishments, members] = await Promise.all([
    ctx.supabase.from("animals").select("*").eq("org_id", ctx.org.id).eq("id", id).maybeSingle(),
    getSpecies(ctx),
    getEstablishments(ctx),
    getMembers(ctx),
  ]);
  if (!data) notFound();
  const animal = data as Animal;
  if (animal.archived_at) redirect(`/animals/${id}`);
  return (
    <>
      <PageHeader eyebrow={animal.code} title={`Editar ${animalLabel(animal)}`} description="Cada cambio queda registrado en la auditoría con el valor anterior. El historial sanitario no se modifica desde aquí." />
      <AnimalForm animal={animal} species={species} establishments={establishments} members={members} canEditCode={can(ctx.role, "animals:archive")} />
    </>
  );
}
