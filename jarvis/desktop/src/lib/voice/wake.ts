// Palabra de activación sobre texto transcrito.
//
// Whisper escribe "JARVIS" de muchas formas ("Jarvis", "Yarvis", "Harvis",
// "Járvis", "Jarbis"…). Se compara cada palabra de las primeras posiciones de la
// frase con la palabra de activación, tras normalizar acentos y aplicar una
// distancia de edición tolerante a esas variantes.

export interface WakeMatch {
  matched: boolean;
  /** Lo que se dijo después de la palabra de activación (la orden). */
  command: string;
}

const MAX_POSITION = 3; // "Oye, JARVIS…", "Hola JARVIS…"

export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

// Sonidos que Whisper confunde al inicio de "jarvis" y similares.
function phonetic(word: string): string {
  return word
    .replace(/^(y|h|ch|sh|g|ll|dj|dy|zh)/, "j")
    .replace(/b/g, "v")
    .replace(/z/g, "s")
    .replace(/(.)\1+/g, "$1");
}

export function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function isWakeWord(word: string, wakeWord: string): boolean {
  const w = phonetic(normalize(word).replace(/[^\p{L}\p{N}]/gu, ""));
  const target = phonetic(normalize(wakeWord).replace(/[^\p{L}\p{N}]/gu, ""));
  if (!w || !target) return false;
  if (w === target) return true;
  // Palabras cortas exigen coincidencia exacta; las largas toleran un error.
  const tolerance = target.length >= 5 ? 1 : 0;
  if (w[0] !== target[0]) return false;
  return editDistance(w, target) <= tolerance;
}

export function matchWake(text: string, wakeWord: string): WakeMatch {
  // Las palabras conservan su posición en el texto original para devolver la orden tal cual se dijo.
  const re = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
  let m: RegExpExecArray | null;
  let position = 0;
  while ((m = re.exec(text)) && position < MAX_POSITION) {
    if (isWakeWord(m[0], wakeWord)) {
      const rest = text.slice(m.index + m[0].length).replace(/^[\s,.;:!?…-]+/u, "").trim();
      return { matched: true, command: rest };
    }
    position++;
  }
  return { matched: false, command: "" };
}

const STOP_WORDS = ["detente", "para", "pará", "basta", "alto", "cancela", "cancelá", "silencio", "stop", "callate", "cállate"];

/** "JARVIS, detente" y similares: orden para detener lo que esté haciendo. */
export function isStopCommand(command: string): boolean {
  const words = normalize(command).replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 3) return false;
  return words.some((w) => STOP_WORDS.map(normalize).includes(w)) && !words.includes("que");
}
