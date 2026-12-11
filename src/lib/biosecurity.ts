/**
 * Centro de bioseguridad: lista de verificación para inspecciones y biblioteca
 * de consulta. Contenido general y preventivo, revisable por la organización;
 * no reemplaza normativas locales ni indicaciones de profesionales veterinarios.
 */

export interface ChecklistItem {
  key: string;
  label: string;
}
export interface ChecklistSection {
  key: string;
  title: string;
  items: ChecklistItem[];
}

export const BIOSECURITY_CHECKLIST: ChecklistSection[] = [
  {
    key: "access",
    title: "Ingreso y circulación",
    items: [
      { key: "access_control", label: "Hay control de ingreso de personas y vehículos" },
      { key: "visitor_log", label: "Se registra a los visitantes" },
      { key: "footbath", label: "Pediluvio / limpieza de calzado operativo en accesos" },
      { key: "vehicle_cleaning", label: "Los vehículos se limpian antes de ingresar a sectores de animales" },
    ],
  },
  {
    key: "hygiene",
    title: "Higiene, limpieza y desinfección",
    items: [
      { key: "hand_hygiene", label: "Punto de lavado de manos con agua y jabón disponible" },
      { key: "ppe", label: "Uso de ropa y elementos de protección personal en el manejo" },
      { key: "cleaning_plan", label: "Existe un plan de limpieza y desinfección de instalaciones" },
      { key: "equipment_cleaning", label: "Instrumental y equipos se limpian entre usos" },
      { key: "water_quality", label: "Bebederos limpios y agua en condiciones" },
    ],
  },
  {
    key: "isolation",
    title: "Cuarentena y aislamiento",
    items: [
      { key: "quarantine_area", label: "Hay un sector separado para animales que ingresan" },
      { key: "isolation_area", label: "Hay un sector para aislar animales enfermos (cuando un profesional lo indique)" },
      { key: "new_animals_records", label: "Los ingresos de animales tienen documentación sanitaria" },
    ],
  },
  {
    key: "waste",
    title: "Residuos y cadáveres",
    items: [
      { key: "waste_management", label: "Residuos sanitarios separados y dispuestos correctamente" },
      { key: "sharps", label: "Agujas y cortopunzantes en descartadores rígidos" },
      { key: "carcasses", label: "Cadáveres retirados y dispuestos según normativa" },
      { key: "manure", label: "Manejo adecuado de estiércol y efluentes" },
    ],
  },
  {
    key: "vectors",
    title: "Control de vectores y plagas",
    items: [
      { key: "rodents", label: "Control de roedores vigente" },
      { key: "insects", label: "Control de moscas, mosquitos y garrapatas" },
      { key: "feed_storage", label: "Alimentos almacenados protegidos de plagas y humedad" },
      { key: "wildlife", label: "Se limita el contacto con fauna silvestre y animales sueltos" },
    ],
  },
  {
    key: "records",
    title: "Registros y capacitación",
    items: [
      { key: "health_records", label: "Registros sanitarios al día (vacunas, desparasitaciones)" },
      { key: "staff_training", label: "Personal capacitado en manejo seguro y zoonosis" },
      { key: "emergency_contacts", label: "Contactos de veterinario y autoridad sanitaria visibles" },
    ],
  },
];

export const CHECKLIST_KEYS = BIOSECURITY_CHECKLIST.flatMap((s) => s.items.map((i) => i.key));

export type ChecklistValue = "ok" | "fail" | "na";

/** Puntaje de cumplimiento (ignora "no aplica"). */
export function checklistScore(values: Record<string, unknown>): { ok: number; fail: number; applicable: number; pct: number | null } {
  let ok = 0;
  let fail = 0;
  for (const k of CHECKLIST_KEYS) {
    if (values[k] === "ok") ok++;
    else if (values[k] === "fail") fail++;
  }
  const applicable = ok + fail;
  return { ok, fail, applicable, pct: applicable ? Math.round((ok / applicable) * 100) : null };
}

export interface LibraryArticle {
  slug: string;
  title: string;
  summary: string;
  category: "higiene" | "desinfeccion" | "residuos" | "vectores" | "zoonosis" | "cuarentena" | "manejo" | "transmisibles";
  sections: { heading: string; points: string[] }[];
}

export const LIBRARY: LibraryArticle[] = [
  {
    slug: "higiene-basica",
    title: "Higiene básica en el manejo de animales",
    category: "higiene",
    summary: "Medidas simples que reducen la transmisión de enfermedades entre animales y hacia las personas.",
    sections: [
      {
        heading: "Antes y después del contacto",
        points: [
          "Lavarse las manos con agua y jabón antes y después de manipular animales, aunque se hayan usado guantes.",
          "Usar ropa de trabajo exclusiva y calzado que se pueda lavar.",
          "No comer, beber ni fumar mientras se manipulan animales o sus secreciones.",
        ],
      },
      {
        heading: "Orden de trabajo",
        points: [
          "Atender primero a los animales sanos, luego a los que están en observación y por último a los enfermos.",
          "Tener elementos (baldes, sogas, instrumental) separados para sectores de aislamiento.",
        ],
      },
    ],
  },
  {
    slug: "limpieza-desinfeccion",
    title: "Limpieza y desinfección de instalaciones",
    category: "desinfeccion",
    summary: "La desinfección solo es eficaz sobre superficies previamente limpias.",
    sections: [
      {
        heading: "Secuencia recomendada",
        points: [
          "Retirar la materia orgánica (estiércol, restos de alimento, camas).",
          "Lavar con agua y detergente; enjuagar.",
          "Aplicar el desinfectante elegido respetando la dilución y el tiempo de contacto que indica el fabricante.",
          "Dejar secar y ventilar antes de reingresar animales.",
        ],
      },
      {
        heading: "Precauciones",
        points: [
          "Usar guantes, protección ocular y ropa adecuada al manipular desinfectantes.",
          "No mezclar productos químicos entre sí.",
          "Registrar fecha, sector y producto utilizado.",
        ],
      },
    ],
  },
  {
    slug: "residuos-sanitarios",
    title: "Manejo de residuos sanitarios y cadáveres",
    category: "residuos",
    summary: "Una disposición incorrecta puede diseminar agentes infecciosos y contaminar el ambiente.",
    sections: [
      {
        heading: "Residuos",
        points: [
          "Descartar agujas y cortopunzantes en recipientes rígidos, sin reencapuchar.",
          "Separar envases de productos veterinarios y disponerlos según la normativa local.",
        ],
      },
      {
        heading: "Cadáveres",
        points: [
          "Evitar el contacto directo y el acceso de perros u otros animales al cadáver.",
          "Ante muertes súbitas o de varios animales, no abrir el cadáver y consultar a un profesional o a la autoridad sanitaria antes de disponerlo.",
          "Disponer los cadáveres según la normativa vigente en la jurisdicción.",
        ],
      },
    ],
  },
  {
    slug: "control-vectores",
    title: "Control de vectores y plagas",
    category: "vectores",
    summary: "Roedores, insectos y garrapatas pueden transmitir enfermedades a animales y personas.",
    sections: [
      {
        heading: "Medidas generales",
        points: [
          "Eliminar acumulaciones de agua estancada y residuos donde se crían insectos.",
          "Almacenar alimentos en recipientes cerrados y elevados.",
          "Mantener un plan de control de roedores con registro de cebaderos.",
          "Revisar periódicamente a los animales en busca de garrapatas y otros ectoparásitos.",
        ],
      },
    ],
  },
  {
    slug: "zoonosis",
    title: "Prevención de zoonosis",
    category: "zoonosis",
    summary: "Las zoonosis son enfermedades que pueden transmitirse entre animales y personas.",
    sections: [
      {
        heading: "Prevención",
        points: [
          "Mantener al día los planes sanitarios indicados por el profesional veterinario.",
          "Usar guantes al asistir partos, abortos o manipular secreciones.",
          "Ante un animal con salivación excesiva y cambios de conducta, evitar el contacto y consultar de inmediato.",
          "Si una persona sufre una mordedura, lavar la herida con abundante agua y jabón y consultar al sistema de salud.",
        ],
      },
      {
        heading: "Grupos de mayor riesgo",
        points: ["Embarazadas, niños, personas mayores e inmunocomprometidas deben extremar las precauciones y evitar tareas de riesgo."],
      },
    ],
  },
  {
    slug: "cuarentena-aislamiento",
    title: "Cuarentena y aislamiento",
    category: "cuarentena",
    summary: "Separar a los animales que ingresan o que están enfermos reduce la diseminación de enfermedades.",
    sections: [
      {
        heading: "Cuarentena de ingresos",
        points: [
          "Mantener a los animales que ingresan separados del resto durante el período que indique el profesional veterinario.",
          "Verificar la documentación sanitaria de origen.",
        ],
      },
      {
        heading: "Aislamiento de enfermos",
        points: [
          "El aislamiento de un animal enfermo debe hacerse bajo indicación profesional.",
          "Usar elementos exclusivos para el sector y atenderlo al final de la rutina.",
          "Registrar en VETGUARD el estado “Aislamiento indicado” y el profesional que lo indicó.",
        ],
      },
    ],
  },
  {
    slug: "manejo-seguro",
    title: "Manejo seguro de animales",
    category: "manejo",
    summary: "Buenas prácticas para el bienestar animal y la seguridad de las personas.",
    sections: [
      {
        heading: "Contención",
        points: [
          "Usar instalaciones adecuadas (mangas, bretes, cepos) en buen estado.",
          "Evitar gritos, golpes y elementos punzantes; mover a los animales con calma.",
          "Trabajar siempre en equipo con animales de gran tamaño.",
        ],
      },
    ],
  },
  {
    slug: "enfermedades-transmisibles",
    title: "Prevención de enfermedades transmisibles",
    category: "transmisibles",
    summary: "Qué hacer ante la sospecha de un problema sanitario colectivo.",
    sections: [
      {
        heading: "Ante varios animales enfermos",
        points: [
          "Registrar el caso en VETGUARD y marcar la sospecha de brote.",
          "Notificar al profesional veterinario y, si corresponde, a la autoridad sanitaria.",
          "Restringir movimientos de animales, personas y vehículos hasta recibir indicaciones.",
          "No automedicar: los tratamientos deben ser indicados por un profesional.",
        ],
      },
    ],
  },
];
