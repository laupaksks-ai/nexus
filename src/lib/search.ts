/** Normaliza un texto de búsqueda para usarlo en filtros `ilike` de PostgREST sin romper la sintaxis. */
export function searchTerm(q: unknown, max = 80): string {
  if (typeof q !== "string") return "";
  return q
    .normalize("NFC")
    .replace(/[%_\\,()*:"'.]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Filtro `or` de PostgREST: cualquier columna contiene el término. */
export function orIlike(columns: string[], term: string): string {
  return columns.map((c) => `${c}.ilike.*${term}*`).join(",");
}
