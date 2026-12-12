// Línea de tiempo maestra (segundos). La música y el diseño sonoro se generaron con estos mismos valores.
export const FPS = 30;
export const TOTAL = 136;

export const ACT = {
  origin: [0, 18],
  challenge: [18, 32],
  birth: [32, 45],
  ecosystem: [45, 72],
  ai: [72, 90],
  offline: [90, 108],
  purpose: [108, 118],
  finale: [118, 136],
} as const;

export const OFFLINE_AT = 95.0;
export const ONLINE_AT = 103.5;
export const LOGO_FINAL = 125.5;

// Narración: archivo, inicio y duración real del audio (medida con ffprobe).
export const VO: { id: string; start: number; dur: number; text: string }[] = [
  { id: "a1_1", start: 3.0, dur: 6.2, text: "Desde siempre, proteger la vida animal ha sido una responsabilidad fundamental." },
  { id: "a1_2", start: 10.0, dur: 1.84, text: "Pero el mundo cambia." },
  { id: "a1_3", start: 12.4, dur: 5.28, text: "Y la manera de cuidar, prevenir y gestionar también debe evolucionar." },
  { id: "a2_1", start: 19.5, dur: 3.32, text: "Cada animal tiene una historia." },
  { id: "a2_2", start: 23.6, dur: 2.56, text: "Cada observación importa." },
  { id: "a2_3", start: 27.2, dur: 3.6, text: "Cada decisión puede marcar la diferencia." },
  { id: "a3_1", start: 35.5, dur: 2.0, text: "Hoy presentamos VETGUARD." },
  { id: "a3_2", start: 38.3, dur: 5.0, text: "Una nueva forma de entender la inteligencia y la gestión de la sanidad animal." },
  { id: "a4_1", start: 46.5, dur: 11.28, text: "Una plataforma diseñada para centralizar información, organizar tareas, documentar cada intervención y facilitar el seguimiento sanitario de múltiples especies." },
  { id: "a5_1", start: 73.2, dur: 11.4, text: "La inteligencia artificial se convierte en una herramienta de apoyo para organizar información y facilitar la detección temprana de situaciones que requieren atención." },
  { id: "a5_2", start: 85.2, dur: 4.16, text: "Siempre al servicio del criterio profesional veterinario." },
  { id: "a6_1", start: 91.3, dur: 4.52, text: "Porque el trabajo de campo no siempre tiene conexión." },
  { id: "a6_2", start: 97.0, dur: 5.52, text: "VETGUARD está diseñado para acompañarte incluso cuando Internet desaparece." },
  { id: "a7_1", start: 109.0, dur: 4.56, text: "Más organización. Más prevención. Más información." },
  { id: "a7_2", start: 114.0, dur: 3.52, text: "Una visión integral de la salud animal." },
  { id: "a8_1", start: 126.2, dur: 1.04, text: "VETGUARD." },
  { id: "a8_2", start: 128.0, dur: 5.16, text: "Tecnología, inteligencia y compromiso al servicio de la vida animal." },
];

/** Las frases largas se dividen en dos subtítulos para que se lean cómodas. */
export const CUES = VO.flatMap((v) => {
  if (v.text.length < 90) return [{ start: v.start, end: v.start + v.dur, text: v.text }];
  const words = v.text.split(" ");
  const half = Math.ceil(words.length / 2);
  const a = words.slice(0, half).join(" ");
  const b = words.slice(half).join(" ");
  const split = v.start + v.dur * (a.length / v.text.length);
  return [
    { start: v.start, end: split, text: a },
    { start: split, end: v.start + v.dur, text: b },
  ];
});
