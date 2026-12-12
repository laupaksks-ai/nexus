import Link from "next/link";
import type { Metadata } from "next";
import { Download, PawPrint, Plus, Search } from "lucide-react";
import { AnimalAvatar } from "@/components/animals/animal-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterForm } from "@/components/shared/filter-form";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { can } from "@/lib/auth/permissions";
import { requireOrg } from "@/lib/auth/session";
import { ageLabel, HEALTH_STATUS, SEX_LABELS } from "@/lib/labels";
import { listAnimals, parseAnimalFilters } from "@/server/animals";
import { getEstablishments, getSpecies } from "@/server/lookups";
import { signedUrls } from "@/server/storage";
import type { HealthStatus } from "@/types/domain";

export const metadata: Metadata = { title: "Animales" };

const PAGE_SIZE = 30;

export default async function AnimalsPage({ searchParams }: PageProps<"/animals">) {
  const ctx = await requireOrg();
  const sp = await searchParams;
  const filters = parseAnimalFilters(sp);
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const [{ rows, total }, species, establishments] = await Promise.all([listAnimals(ctx, filters, page, PAGE_SIZE), getSpecies(ctx), getEstablishments(ctx)]);
  const photos = await signedUrls(ctx, rows.map((r) => r.photo_path));
  const params = {
    q: filters.q || undefined,
    species: filters.species || undefined,
    status: filters.status || undefined,
    establishment: filters.establishment || undefined,
    archived: filters.archived ? "1" : undefined,
    sort: filters.sort !== "code" ? filters.sort : undefined,
  };
  const exportQs = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  const hasFilters = Boolean(filters.q || filters.species || filters.status || filters.establishment || filters.archived);

  return (
    <>
      <PageHeader
        eyebrow="Registro"
        title="Animales"
        description="Fichas individuales con historial sanitario completo, identificación y ubicación."
        actions={
          <>
            {can(ctx.role, "data:export") ? (
              <Button asChild variant="outline">
                <a href={`/api/export/animals${exportQs ? `?${exportQs}` : ""}`} download>
                  <Download /> Exportar CSV
                </a>
              </Button>
            ) : null}
            {can(ctx.role, "animals:write") ? (
              <Button asChild>
                <Link href="/animals/new">
                  <Plus /> Nuevo animal
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      <FilterForm action="/animals" className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={filters.q} placeholder="Nombre, código, caravana, microchip, raza…" className="pl-9" aria-label="Buscar animales" />
        </div>
        <NativeSelect name="species" defaultValue={filters.species} aria-label="Especie">
          <option value="">Todas las especies</option>
          {species.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="status" defaultValue={filters.status} aria-label="Estado sanitario">
          <option value="">Todos los estados</option>
          <option value="follow_up">En seguimiento (todos)</option>
          {(Object.keys(HEALTH_STATUS) as HealthStatus[]).map((s) => (
            <option key={s} value={s}>
              {HEALTH_STATUS[s].label}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="establishment" defaultValue={filters.establishment} aria-label="Establecimiento">
          <option value="">Todos los establecimientos</option>
          <option value="none">Sin establecimiento</option>
          {establishments.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect name="sort" defaultValue={filters.sort} aria-label="Orden">
          <option value="code">Orden: identificador</option>
          <option value="name">Orden: nombre</option>
          <option value="updated">Orden: última modificación</option>
        </NativeSelect>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input type="checkbox" name="archived" value="1" defaultChecked={filters.archived} className="size-4 accent-[var(--primary)]" />
            Bajas
          </label>
          <Button type="submit" variant="secondary" size="sm">
            Aplicar
          </Button>
        </div>
      </FilterForm>

      {rows.length === 0 ? (
        <EmptyState
          icon={PawPrint}
          title={hasFilters ? "Ningún animal coincide con los filtros" : "Todavía no hay animales registrados"}
          description={hasFilters ? "Probá con otro término o quitá filtros." : "Registrá el primer animal para comenzar su historial sanitario."}
          action={
            hasFilters ? (
              <Button asChild variant="outline">
                <Link href="/animals">Quitar filtros</Link>
              </Button>
            ) : can(ctx.role, "animals:write") ? (
              <Button asChild>
                <Link href="/animals/new">Registrar animal</Link>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="gap-0 py-0">
          {/* Móvil: tarjetas */}
          <ul className="stagger divide-y divide-border md:hidden">
            {rows.map((a) => (
              <li key={a.id}>
                <Link href={`/animals/${a.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors duration-150 active:bg-accent/50">
                  <AnimalAvatar url={a.photo_path ? photos.get(a.photo_path) : null} name={a.name ?? a.code} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {a.name ?? a.code} <span className="font-mono text-xs text-muted-foreground">{a.name ? a.code : ""}</span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {a.species?.name ?? "—"}
                      {a.breed ? ` · ${a.breed}` : ""}
                      {a.tag_number ? ` · ${a.tag_number}` : ""}
                    </p>
                  </div>
                  <Badge variant={HEALTH_STATUS[a.health_status].variant} className="shrink-0">
                    {HEALTH_STATUS[a.health_status].label}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
          {/* Escritorio: tabla */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-5">Animal</TableHead>
                  <TableHead>Especie / raza</TableHead>
                  <TableHead>Sexo · edad</TableHead>
                  <TableHead>Identificación</TableHead>
                  <TableHead>Establecimiento</TableHead>
                  <TableHead className="pr-5">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((a) => (
                  <TableRow key={a.id} className="group">
                    <TableCell className="pl-5">
                      <Link href={`/animals/${a.id}`} className="flex items-center gap-3 group-hover:text-primary">
                        <AnimalAvatar url={a.photo_path ? photos.get(a.photo_path) : null} name={a.name ?? a.code} className="size-9" />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{a.name ?? "Sin nombre"}</span>
                          <span className="block font-mono text-xs text-muted-foreground">{a.code}</span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      {a.species?.name ?? "—"}
                      {a.breed ? <span className="block text-xs text-muted-foreground">{a.breed}</span> : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {SEX_LABELS[a.sex]}
                      <span className="block text-xs text-muted-foreground">{ageLabel(a.birth_date, a.birth_date_estimated)}</span>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {a.tag_number ?? "—"}
                      {a.microchip ? <span className="block text-muted-foreground">µchip {a.microchip}</span> : null}
                    </TableCell>
                    <TableCell className="text-sm">
                      {a.establishments?.name ?? <span className="text-muted-foreground">—</span>}
                      {a.location_detail ? <span className="block text-xs text-muted-foreground">{a.location_detail}</span> : null}
                    </TableCell>
                    <TableCell className="pr-5">
                      <Badge variant={HEALTH_STATUS[a.health_status].variant}>{HEALTH_STATUS[a.health_status].label}</Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="border-t border-border py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/animals" params={params} />
          </div>
        </Card>
      )}
    </>
  );
}
