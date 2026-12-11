/**
 * Salvaguardas deterministas sobre la salida de VETGUARD Intelligence.
 *
 * El modelo recibe instrucciones de no indicar medicamentos ni dosis, pero la
 * aplicación no depende solo de eso: toda la salida pasa por este filtro antes
 * de mostrarse o guardarse. También se fija un piso de urgencia a partir de los
 * signos de alarma detectados localmente (lib/clinical.ts).
 */
import type { RedFlag } from "@/lib/clinical";
import type { Urgency } from "@/types/domain";

export const PHARMA_NOTICE = "[Indicación farmacológica omitida — los medicamentos y las dosis los define únicamente un profesional veterinario]";

const PHARMA_PATTERNS: RegExp[] = [
  /\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|µg|g|ml|mL|cc|ui|UI|U\.I\.)\s*(?:\/\s*(?:kg|kilo|animal|cabeza|d[ií]a|litro|l))?\b/i,
  /\bmg\s*\/\s*kg\b/i,
  /\b(?:cada|c\/)\s*\d+\s*(?:h|hs|horas)\b/i,
  /\b(?:administr(?:ar|e|á)|aplic(?:ar|ue|á)|inyect(?:ar|e|á)|d(?:ar|é|ele))\b[^.]{0,40}\b(?:antibi[oó]tico|antiinflamatorio|corticoide|analg[eé]sico|ivermectina|penicilina|oxitetraciclina|enrofloxacina|amoxicilina|meloxicam|flunixin|dexametasona|ketoprofeno|tramadol|metamizol|dipirona|fenilbutazona|doramectina|albendazol|levamisol)/i,
  /\b(?:ivermectina|penicilina|oxitetraciclina|enrofloxacina|amoxicilina|meloxicam|flunixin|dexametasona|ketoprofeno|tramadol|metamizol|dipirona|fenilbutazona|doramectina|albendazol|levamisol|carprofeno|prednisolona|ceftiofur|tilosina|gentamicina|sulfa\w*)\b/i,
];

export function containsPharmacology(text: string): boolean {
  return PHARMA_PATTERNS.some((p) => p.test(text));
}

/** Reemplaza las oraciones con contenido farmacológico. Devuelve el texto y si hubo cambios. */
export function scrubText(text: string): { text: string; removed: boolean } {
  if (!containsPharmacology(text)) return { text, removed: false };
  const sentences = text.split(/(?<=[.;!?])\s+/);
  const kept = sentences.map((s) => (containsPharmacology(s) ? null : s));
  const out = kept.filter(Boolean).join(" ").trim();
  return { text: out ? `${out} ${PHARMA_NOTICE}` : PHARMA_NOTICE, removed: true };
}

/** Recorre recursivamente la salida estructurada y filtra todas las cadenas. */
export function scrubDeep<T>(value: T): { value: T; removed: number } {
  let removed = 0;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const r = scrubText(v);
      if (r.removed) removed++;
      return r.text;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { value: walk(value) as T, removed };
}

const RANK: Record<Urgency, number> = { routine: 0, priority: 1, urgent: 2, emergency: 3 };
const EMERGENCY_FLAGS = new Set(["breathing", "seizure", "bleeding", "down", "colic", "poison", "heat", "temperature", "multiple_deaths"]);

/** Urgencia mínima según signos de alarma detectados localmente. */
export function urgencyFloor(flags: RedFlag[]): Urgency {
  if (flags.some((f) => EMERGENCY_FLAGS.has(f.key))) return "emergency";
  if (flags.length) return "urgent";
  return "routine";
}

export function maxUrgency(a: Urgency, b: Urgency): Urgency {
  return RANK[a] >= RANK[b] ? a : b;
}
