import { describe, expect, it } from "vitest";
import { Segmenter, thresholdFactor, toPcm16 } from "./vad";
import { isStopCommand, isWakeWord, matchWake } from "./wake";
import { chunkSentences, speakableText } from "./speech";

const RATE = 16000;
const FRAME = 512; // 32 ms
const tone = (amp: number) => {
  const f = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) f[i] = amp * Math.sin((2 * Math.PI * 220 * i) / RATE);
  return f;
};
const noise = (amp: number, seed = 1) => {
  let x = seed;
  const f = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    f[i] = amp * ((x / 2147483648) * 2 - 1);
  }
  return f;
};
const feed = (seg: Segmenter, frame: () => Float32Array, ms: number) =>
  Array.from({ length: Math.round(ms / 32) }, () => seg.push(frame())).flat();

describe("Segmenter", () => {
  it("corta una frase entre silencios e incluye el inicio", () => {
    const seg = new Segmenter({ sampleRate: RATE, sensitivity: 0.5 });
    expect(feed(seg, () => noise(0.003), 1000)).toEqual([]);
    const start = feed(seg, () => tone(0.2), 800);
    expect(start.map((e) => e.type)).toEqual(["speech_start"]);
    const end = feed(seg, () => noise(0.003), 900);
    const segment = end.find((e) => e.type === "segment");
    expect(segment && segment.type === "segment" && segment.durationMs).toBeGreaterThan(800 + 250);
  });

  it("descarta golpes cortos y no se dispara con ruido constante", () => {
    const seg = new Segmenter({ sampleRate: RATE, sensitivity: 0.5 });
    feed(seg, () => noise(0.003), 600);
    const click = [...feed(seg, () => tone(0.3), 64), ...feed(seg, () => noise(0.003), 900)];
    expect(click.map((e) => e.type)).toEqual(["speech_start", "discard"]);
    const fan = new Segmenter({ sampleRate: RATE, sensitivity: 0.5 });
    expect(feed(fan, () => noise(0.05, 7), 3000).filter((e) => e.type === "speech_start").length).toBeLessThanOrEqual(1);
  });

  it("la sensibilidad y el refuerzo cambian el umbral", () => {
    expect(thresholdFactor(1)).toBeLessThan(thresholdFactor(0));
    const seg = new Segmenter({ sampleRate: RATE, sensitivity: 0.5 });
    feed(seg, () => noise(0.003), 600);
    seg.boost = 50;
    expect(feed(seg, () => tone(0.05), 300)).toEqual([]);
    seg.boost = 1;
    expect(feed(seg, () => tone(0.05), 100).map((e) => e.type)).toEqual(["speech_start"]);
  });

  it("corta frases demasiado largas y permite cerrar a mano", () => {
    const seg = new Segmenter({ sampleRate: RATE, sensitivity: 0.5, maxSegmentMs: 2000 });
    feed(seg, () => noise(0.003), 300);
    expect(feed(seg, () => tone(0.2), 2500).some((e) => e.type === "segment")).toBe(true);
    const push = new Segmenter({ sampleRate: RATE, sensitivity: 0.5 });
    feed(push, () => noise(0.003), 300);
    feed(push, () => tone(0.2), 600);
    expect(push.flush().map((e) => e.type)).toEqual(["segment"]);
    expect(push.flush()).toEqual([]);
  });

  it("convierte a PCM16", () => {
    const view = new DataView(toPcm16(new Float32Array([0, 1, -1, 2])));
    expect([view.getInt16(0, true), view.getInt16(2, true), view.getInt16(4, true), view.getInt16(6, true)]).toEqual([
      0, 32767, -32768, 32767,
    ]);
  });
});

describe("palabra de activación", () => {
  it("acepta las grafías que produce Whisper", () => {
    for (const w of ["JARVIS", "Jarvis,", "Járvis", "Yarvis", "Harvis", "Charvis", "Jarbis", "Jarviss", "Jarvi"])
      expect(isWakeWord(w, "jarvis"), w).toBe(true);
    for (const w of ["Javier", "jardín", "Travis", "servis", "marvin", "ja"]) expect(isWakeWord(w, "jarvis"), w).toBe(false);
  });

  it("extrae la orden y solo mira el comienzo de la frase", () => {
    expect(matchWake("JARVIS, abrí la calculadora.", "jarvis")).toEqual({ matched: true, command: "abrí la calculadora." });
    expect(matchWake("Oye Yarvis ¿qué hora es?", "jarvis")).toEqual({ matched: true, command: "¿qué hora es?" });
    expect(matchWake("Jarvis.", "jarvis")).toEqual({ matched: true, command: "" });
    expect(matchWake("Le conté a mi amigo que Jarvis es genial", "jarvis").matched).toBe(false);
    expect(matchWake("Hola Viernes, apagá la luz", "viernes")).toEqual({ matched: true, command: "apagá la luz" });
  });

  it("reconoce la orden de detenerse", () => {
    for (const c of ["detente", "Para.", "basta ya", "Stop!", "cállate"]) expect(isStopCommand(c), c).toBe(true);
    for (const c of ["para qué sirve esto", "abrí el bloc de notas", ""]) expect(isStopCommand(c), c).toBe(false);
  });
});

describe("texto hablado", () => {
  it("quita markdown, enlaces y código", () => {
    expect(speakableText("## Hola\n**Listo**: mirá [la guía](https://x.y) y `npm test`.\n```js\nx()\n```")).toBe(
      "Hola Listo: mirá la guía y npm test. (bloque de código omitido)",
    );
  });

  it("divide en fragmentos sin cortar palabras", () => {
    const long = "palabra ".repeat(80).trim() + ". Fin.";
    const parts = chunkSentences(long, 100);
    expect(parts.every((p) => p.length <= 100)).toBe(true);
    expect(parts.join(" ").split(/\s+/).length).toBe(long.split(/\s+/).length);
    expect(chunkSentences("Hola. ¿Qué tal? Bien.", 220)).toEqual(["Hola. ¿Qué tal? Bien."]);
  });
});
