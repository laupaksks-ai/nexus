import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { SpeciesForm, SpeciesToggle } from "@/modules/establishments/species-forms";
import { getSpecies } from "@/server/lookups";

export const metadata: Metadata = { title: "Especies" };

export default async function SpeciesPage() {
  const ctx = await requireOrg();
  const species = await getSpecies(ctx);
  const manage = can(ctx.role, "species:manage");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Especies de la organización</CardTitle>
            <CardDescription>Las especies base vienen precargadas. Desactivar una especie no afecta a los animales ya registrados.</CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-border">
            {species.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  {s.name}
                  <code className="text-xs text-muted-foreground">{s.code}</code>
                  {s.is_system ? <Badge variant="secondary">Base</Badge> : null}
                  {!s.active ? <Badge variant="outline">Inactiva</Badge> : null}
                </span>
                {manage ? <SpeciesToggle id={s.id} active={s.active} /> : null}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      {manage ? (
        <Card className="h-fit">
          <CardHeader>
            <div>
              <CardTitle>Agregar especie</CardTitle>
              <CardDescription>Para especies no incluidas (porcinos, aves, camélidos, etc.).</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <SpeciesForm />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
