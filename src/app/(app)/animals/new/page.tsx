import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { AnimalForm } from "@/modules/animals/animal-form";
import { getEstablishments, getMembers, getSpecies } from "@/server/lookups";

export const metadata: Metadata = { title: "Nuevo animal" };

export default async function NewAnimalPage({ searchParams }: PageProps<"/animals/new">) {
  const ctx = await requireOrg("animals:write");
  const sp = await searchParams;
  const [species, establishments, members] = await Promise.all([getSpecies(ctx), getEstablishments(ctx), getMembers(ctx)]);
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).slice(0, 60) : undefined);
  return (
    <>
      <PageHeader eyebrow="Registro" title="Nuevo animal" description="El identificador interno y el código QR se generan automáticamente." />
      <AnimalForm
        species={species}
        establishments={establishments}
        members={members}
        canEditCode={can(ctx.role, "animals:archive")}
        defaults={{ species_id: str("species"), establishment_id: str("establishment"), tag_number: str("tag") }}
      />
    </>
  );
}
