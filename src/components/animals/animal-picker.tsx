"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Loader2, QrCode, Search, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HEALTH_STATUS } from "@/lib/labels";
import { getOfflineAnimal, listOfflineAnimals } from "@/lib/offline/db";
import { searchAnimalsAction, type AnimalOption } from "@/modules/inspections/actions";
import type { HealthStatus } from "@/types/domain";

async function searchOffline(q: string, establishment?: string | null): Promise<AnimalOption[]> {
  const all = await listOfflineAnimals().catch(() => []);
  const t = q.trim().toLowerCase();
  return all
    .filter((a) => (!establishment || a.establishment_id === establishment) && (!t || [a.name, a.code, a.tag_number, a.microchip].some((v) => v?.toLowerCase().includes(t))))
    .slice(0, 25)
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      species_id: a.species_id,
      species_name: a.species_name,
      establishment_id: a.establishment_id,
      tag_number: a.tag_number,
      health_status: a.health_status,
    }));
}

/**
 * Selector de animal para formularios de campo. Con conexión busca en el
 * servidor; sin conexión, en la copia local descargada en “Modo campo”.
 */
export function AnimalPicker({
  value,
  onChange,
  establishment,
  error,
}: {
  value: AnimalOption | null;
  onChange: (a: AnimalOption | null) => void;
  establishment?: string | null;
  error?: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<AnimalOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [offline, setOffline] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (value) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      setLoading(true);
      let list: AnimalOption[] = [];
      let usedOffline = !navigator.onLine;
      if (!usedOffline) {
        try {
          const res = await searchAnimalsAction({ q, establishment: establishment || null });
          if (res.ok) list = res.data;
          else usedOffline = true;
        } catch {
          usedOffline = true;
        }
      }
      if (usedOffline) list = await searchOffline(q, establishment);
      if (id === seq.current) {
        setResults(list);
        setOffline(usedOffline);
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, establishment, value]);

  if (value) {
    const st = HEALTH_STATUS[value.health_status as HealthStatus];
    return (
      <div className="flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {value.name ?? value.code} <span className="font-mono text-xs text-muted-foreground">{value.name ? value.code : ""}</span>
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {value.species_name}
            {value.tag_number ? ` · ${value.tag_number}` : ""}
          </p>
        </div>
        {st ? <Badge variant={st.variant}>{st.label}</Badge> : null}
        <Button type="button" variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Cambiar animal">
          <X />
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, código, caravana o microchip" className="pl-9" aria-label="Buscar animal" aria-invalid={Boolean(error)} />
          {loading ? <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-muted-foreground" /> : null}
        </div>
        <Button asChild type="button" variant="outline" aria-label="Escanear QR o caravana">
          <Link href="/scan?then=inspection">
            <QrCode />
          </Link>
        </Button>
      </div>
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {offline ? <p className="text-xs text-warning">Sin conexión: buscando en la copia local del modo campo.</p> : null}
      <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-xl border border-border" role="listbox" aria-label="Resultados">
        {results.length === 0 && !loading ? <li className="px-3 py-3 text-sm text-muted-foreground">Sin resultados.</li> : null}
        {results.map((a) => (
          <li key={a.id}>
            <button type="button" role="option" aria-selected={false} onClick={() => onChange(a)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-accent/50">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{a.name ?? a.code}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  <span className="font-mono">{a.code}</span> · {a.species_name}
                  {a.tag_number ? ` · ${a.tag_number}` : ""}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Las pantallas de campo guardadas por el service worker se sirven sin la
 * consulta (?animal=…), así que el servidor no puede preseleccionar el animal.
 * Este efecto lo recupera de la URL y de la copia local cuando hace falta.
 */
export function useAnimalFromUrlOffline(missing: boolean, onFound: (a: AnimalOption) => void) {
  useEffect(() => {
    if (!missing) return;
    const id = new URLSearchParams(window.location.search).get("animal");
    if (!id) return;
    let alive = true;
    getOfflineAnimal(id)
      .then((a) => {
        if (alive && a)
          onFound({ id: a.id, code: a.code, name: a.name, species_id: a.species_id, species_name: a.species_name, establishment_id: a.establishment_id, tag_number: a.tag_number, health_status: a.health_status });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // Solo al montar: la URL inicial es la que importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
