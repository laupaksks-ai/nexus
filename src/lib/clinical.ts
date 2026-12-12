/**
 * Vocabulario de signos observables y detección determinista de signos de alarma.
 *
 * IMPORTANTE: esto NO es un sistema de diagnóstico. Solo reconoce descripciones
 * de signos que, en cualquier especie doméstica, justifican priorizar la
 * evaluación veterinaria presencial. Funciona sin conexión y sin IA, para que
 * un caso grave nunca quede demorado por un formulario o por la falta de red.
 */

export const COMMON_SIGNS = [
  "decaimiento",
  "fiebre",
  "falta de apetito",
  "tos",
  "secreción nasal",
  "dificultad respiratoria",
  "diarrea",
  "vómitos",
  "cojera",
  "heridas",
  "inflamación",
  "pérdida de peso",
  "lesiones en piel",
  "caída de pelo",
  "secreción ocular",
  "salivación excesiva",
  "temblores",
  "incoordinación",
  "distensión abdominal",
  "sangrado",
  "parásitos visibles",
  "mastitis / ubre alterada",
  "aborto",
  "dolor a la palpación",
] as const;

export interface RedFlag {
  key: string;
  label: string;
  /** Por qué se prioriza la evaluación profesional (lenguaje general, no diagnóstico). */
  reason: string;
  zoonotic?: boolean;
}

const RULES: (RedFlag & { patterns: RegExp[] })[] = [
  {
    key: "breathing",
    label: "Dificultad respiratoria marcada",
    reason: "La dificultad para respirar puede empeorar en poco tiempo.",
    patterns: [/dificultad (para )?respira/i, /no puede respirar/i, /respira con la boca abierta/i, /ahog/i, /asfixi/i, /disnea/i],
  },
  {
    key: "seizure",
    label: "Convulsiones o alteración neurológica",
    reason: "Convulsiones, incoordinación severa o cambios bruscos de conducta requieren evaluación inmediata.",
    patterns: [/convuls/i, /ataque/i, /espasmo/i, /no reacciona/i, /incoordinaci[oó]n severa/i, /da vueltas en c[ií]rculo/i, /presiona la cabeza/i],
  },
  {
    key: "bleeding",
    label: "Sangrado abundante",
    reason: "Una hemorragia importante es una urgencia.",
    patterns: [/sangrado (abundante|profuso|que no para)/i, /hemorragia/i, /sangra mucho/i, /pierde mucha sangre/i],
  },
  {
    key: "down",
    label: "Animal caído que no se levanta",
    reason: "Un animal que no logra incorporarse necesita atención sin demora.",
    patterns: [/no se (puede )?levanta/i, /ca[ií]d[oa] (y )?sin poder/i, /dec[uú]bito/i, /postrad/i, /no se para/i],
  },
  {
    key: "colic",
    label: "Distensión abdominal o dolor abdominal intenso",
    reason: "La distensión abdominal marcada o el dolor intenso (por ejemplo, revolcarse) pueden agravarse rápidamente.",
    patterns: [/distensi[oó]n abdominal/i, /panza (muy )?hinchada/i, /hinchaz[oó]n (del|de la) (abdomen|panza)/i, /timpan/i, /c[oó]lico/i, /se revuelca/i, /se tira al suelo/i],
  },
  {
    key: "poison",
    label: "Posible intoxicación",
    reason: "Ante sospecha de ingestión de tóxicos, la consulta debe ser inmediata.",
    patterns: [/intoxic/i, /envenen/i, /veneno/i, /comi[oó] (raticida|veneno|plaguicida|herbicida)/i, /tóxico/i],
  },
  {
    key: "trauma",
    label: "Traumatismo grave o fractura",
    reason: "Fracturas, heridas profundas o atropellos requieren atención inmediata.",
    patterns: [/fractura/i, /hueso expuesto/i, /herida profunda/i, /atropell/i, /mordedura grave/i, /quemadura/i],
  },
  {
    key: "birth",
    label: "Parto complicado",
    reason: "Un parto prolongado o con dificultad pone en riesgo a la madre y la cría.",
    patterns: [/parto (complicado|dif[ií]cil|prolongado|trabado)/i, /no puede parir/i, /distocia/i, /prolapso/i],
  },
  {
    key: "multiple_deaths",
    label: "Muertes súbitas o varios animales afectados a la vez",
    reason: "Varias muertes o animales enfermos al mismo tiempo pueden indicar un problema sanitario colectivo: notificá a un profesional y evitá movimientos de animales.",
    patterns: [/muerte s[uú]bita/i, /murieron (varios|\d+)/i, /varios (animales )?muertos/i, /mortandad/i, /muchos (animales )?enfermos/i, /varios con los mismos s[ií]ntomas/i, /se est[aá]n muriendo/i],
  },
  {
    key: "rabies_like",
    label: "Salivación excesiva con cambios de conducta",
    reason: "Esta combinación exige evitar el contacto directo y consultar de inmediato a un profesional o a la autoridad sanitaria.",
    zoonotic: true,
    patterns: [/(saliva|baba).{0,60}(agresiv|conducta|comportamiento|muerde|par[aá]lisis)/i, /(agresiv|muerde|par[aá]lisis).{0,60}(saliva|baba)/i, /hidrofobia/i, /rabia/i],
  },
  {
    key: "human_contact",
    label: "Mordedura o contacto de riesgo con personas",
    reason: "Si una persona fue mordida o tuvo contacto con secreciones de un animal enfermo, debe consultar al sistema de salud.",
    zoonotic: true,
    patterns: [/mordi[oó] a (una persona|un niño|alguien)/i, /mordedura (a|en) (una persona|humano)/i, /persona mordida/i],
  },
  {
    key: "heat",
    label: "Golpe de calor",
    reason: "El golpe de calor puede ser fatal en minutos.",
    patterns: [/golpe de calor/i, /jadea sin parar/i, /insolaci[oó]n/i],
  },
];

/** Signos de alarma presentes en un texto libre (y en una lista de signos). */
export function detectRedFlags(text: string, signs: readonly string[] = [], temperatureC?: number | null): RedFlag[] {
  const haystack = `${text}\n${signs.join(", ")}`;
  const found = new Map<string, RedFlag>();
  for (const r of RULES) {
    if (r.patterns.some((p) => p.test(haystack))) found.set(r.key, { key: r.key, label: r.label, reason: r.reason, zoonotic: r.zoonotic });
  }
  if (temperatureC != null && Number.isFinite(temperatureC) && (temperatureC >= 41 || temperatureC <= 36)) {
    found.set("temperature", {
      key: "temperature",
      label: `Temperatura extrema registrada (${temperatureC} °C)`,
      reason: "Una temperatura corporal muy alta o muy baja requiere evaluación profesional.",
    });
  }
  return [...found.values()];
}
