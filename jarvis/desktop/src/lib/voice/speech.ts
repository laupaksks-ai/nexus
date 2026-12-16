// Síntesis de voz con las voces instaladas en Windows (SAPI / OneCore) a través
// de speechSynthesis de Chromium. No usa servicios externos.

export interface SpeakOptions {
  voice: string;
  rate: number;
  volume: number;
  language: "es" | "en";
}

/** Prepara el texto de una respuesta para leerla en voz alta. */
export function speakableText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " (bloque de código omitido) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/[*_~|>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Divide en fragmentos cortos: Chromium corta las locuciones muy largas. */
export function chunkSentences(text: string, max = 220): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length > max) {
      // Frase demasiado larga: se corta entre palabras.
      if (cur) out.push(cur);
      cur = "";
      for (const word of s.split(" ")) {
        if ((cur + " " + word).trim().length > max && cur) {
          out.push(cur);
          cur = word;
        } else cur = (cur + " " + word).trim();
      }
      continue;
    }
    if ((cur + " " + s).trim().length > max) {
      out.push(cur);
      cur = s;
    } else cur = (cur + " " + s).trim();
  }
  if (cur) out.push(cur);
  return out;
}

export function speechAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

/** Voces locales, primero las del idioma pedido. */
export function listVoices(language: "es" | "en"): SpeechSynthesisVoice[] {
  if (!speechAvailable()) return [];
  const voices = window.speechSynthesis.getVoices().filter((v) => v.localService);
  return voices.sort((a, b) => Number(b.lang.startsWith(language)) - Number(a.lang.startsWith(language)) || a.name.localeCompare(b.name));
}

export class Speaker {
  private queue = 0;
  onStateChange: (speaking: boolean) => void = () => {};

  get speaking(): boolean {
    return this.queue > 0;
  }

  speak(text: string, opts: SpeakOptions): boolean {
    if (!speechAvailable()) return false;
    const clean = speakableText(text);
    if (!clean) return false;
    const synth = window.speechSynthesis;
    const voices = listVoices(opts.language);
    const voice = voices.find((v) => v.name === opts.voice) ?? voices.find((v) => v.lang.startsWith(opts.language)) ?? null;
    for (const part of chunkSentences(clean)) {
      const u = new SpeechSynthesisUtterance(part);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? (opts.language === "es" ? "es-ES" : "en-US");
      u.rate = opts.rate;
      u.volume = opts.volume;
      const done = () => {
        this.queue = Math.max(0, this.queue - 1);
        if (this.queue === 0) this.onStateChange(false);
      };
      u.onend = done;
      u.onerror = done;
      this.queue++;
      synth.speak(u);
    }
    if (this.queue > 0) this.onStateChange(true);
    return true;
  }

  cancel(): void {
    if (!speechAvailable()) return;
    const was = this.queue > 0;
    this.queue = 0;
    window.speechSynthesis.cancel();
    if (was) this.onStateChange(false);
  }
}
