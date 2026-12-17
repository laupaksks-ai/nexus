/**
 * Arma un filtro `or` de PostgREST para buscar texto en varias columnas.
 * Quita los caracteres con significado en la sintaxis del filtro (comas,
 * paréntesis, comodines) para que la búsqueda no pueda alterar la consulta.
 */
export function ilikeAny(query: string, columns: string[]): string | null {
  const term = query.replace(/[%_*,()\\"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!term) return null;
  return columns.map((c) => `${c}.ilike.*${term}*`).join(",");
}

export const firstParam = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function pageParam(v: string | string[] | undefined): number {
  const n = Number(firstParam(v));
  return Number.isInteger(n) && n > 0 && n < 10_000 ? n : 1;
}
