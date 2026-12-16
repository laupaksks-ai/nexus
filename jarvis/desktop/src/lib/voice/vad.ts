// Detector de voz por energía: corta el audio del micrófono en frases.
//
// Trabaja con bloques de muestras float32 (16 kHz). Mantiene un piso de ruido
// adaptativo; una frase empieza cuando la energía supera ese piso por un margen
// que depende de la sensibilidad, y termina tras `hangoverMs` de silencio.
// No envía nada a ningún lado: solo devuelve los segmentos completos.

export interface SegmenterOptions {
  sampleRate: number;
  /** 0 (poco sensible) … 1 (muy sensible). */
  sensitivity: number;
  hangoverMs?: number;
  minSpeechMs?: number;
  maxSegmentMs?: number;
  prerollMs?: number;
}

export type SegmenterEvent =
  | { type: "speech_start" }
  | { type: "segment"; samples: Float32Array; durationMs: number }
  | { type: "discard"; reason: "short" };

const MIN_FLOOR = 0.002;

export function rms(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return frame.length ? Math.sqrt(sum / frame.length) : 0;
}

/** Margen sobre el piso de ruido: sensibilidad 1 → ×1.8, 0 → ×6. */
export function thresholdFactor(sensitivity: number): number {
  const s = Math.min(1, Math.max(0, sensitivity));
  return 6 - s * 4.2;
}

export class Segmenter {
  private floor = 0.01;
  private speaking = false;
  private chunks: Float32Array[] = [];
  private preroll: Float32Array[] = [];
  private prerollSamples = 0;
  private speechSamples = 0;
  private totalSamples = 0;
  private silentSamples = 0;
  private readonly opts: Required<SegmenterOptions>;
  /** Multiplicador temporal del umbral (p. ej. mientras JARVIS habla). */
  boost = 1;

  constructor(options: SegmenterOptions) {
    this.opts = { hangoverMs: 700, minSpeechMs: 250, maxSegmentMs: 30000, prerollMs: 300, ...options };
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  get noiseFloor(): number {
    return this.floor;
  }

  setSensitivity(sensitivity: number): void {
    this.opts.sensitivity = sensitivity;
  }

  reset(): void {
    this.speaking = false;
    this.chunks = [];
    this.preroll = [];
    this.prerollSamples = 0;
    this.speechSamples = 0;
    this.totalSamples = 0;
    this.silentSamples = 0;
  }

  /** Procesa un bloque y devuelve los eventos que produce (cero o más). */
  push(frame: Float32Array): SegmenterEvent[] {
    const events: SegmenterEvent[] = [];
    const level = rms(frame);
    const ms = (n: number) => (n / this.opts.sampleRate) * 1000;
    const threshold = Math.max(MIN_FLOOR, this.floor) * thresholdFactor(this.opts.sensitivity) * this.boost;
    const loud = level > threshold;

    if (!this.speaking) {
      // El piso se adapta solo fuera de la voz (rápido hacia abajo, lento hacia arriba).
      const rate = level < this.floor ? 0.2 : 0.02;
      this.floor = Math.max(MIN_FLOOR, this.floor + (level - this.floor) * rate);
      this.preroll.push(frame);
      this.prerollSamples += frame.length;
      while (this.preroll.length > 1 && ms(this.prerollSamples - this.preroll[0].length) >= this.opts.prerollMs) {
        this.prerollSamples -= this.preroll.shift()!.length;
      }
      if (loud) {
        this.speaking = true;
        this.chunks = [...this.preroll];
        this.totalSamples = this.prerollSamples;
        this.preroll = [];
        this.prerollSamples = 0;
        this.speechSamples = frame.length;
        this.silentSamples = 0;
        events.push({ type: "speech_start" });
      }
      return events;
    }

    this.chunks.push(frame);
    this.totalSamples += frame.length;
    if (loud) {
      this.speechSamples += frame.length;
      this.silentSamples = 0;
    } else {
      this.silentSamples += frame.length;
    }
    const ended = ms(this.silentSamples) >= this.opts.hangoverMs;
    const tooLong = ms(this.totalSamples) >= this.opts.maxSegmentMs;
    if (ended || tooLong) {
      if (ms(this.speechSamples) < this.opts.minSpeechMs) {
        events.push({ type: "discard", reason: "short" });
      } else {
        const samples = concat(this.chunks, this.totalSamples);
        events.push({ type: "segment", samples, durationMs: ms(samples.length) });
      }
      this.speaking = false;
      this.chunks = [];
      this.speechSamples = 0;
      this.totalSamples = 0;
      this.silentSamples = 0;
    }
    return events;
  }

  /** Cierra la frase en curso (modo pulsar para hablar). */
  flush(): SegmenterEvent[] {
    if (!this.speaking) return [];
    const ms = (this.speechSamples / this.opts.sampleRate) * 1000;
    const samples = concat(this.chunks, this.totalSamples);
    this.reset();
    if (ms < this.opts.minSpeechMs) return [{ type: "discard", reason: "short" }];
    return [{ type: "segment", samples, durationMs: (samples.length / this.opts.sampleRate) * 1000 }];
  }
}

export function concat(chunks: Float32Array[], total?: number): Float32Array {
  const out = new Float32Array(total ?? chunks.reduce((n, c) => n + c.length, 0));
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** Float32 [-1, 1] → PCM 16 bits little-endian. */
export function toPcm16(samples: Float32Array): ArrayBuffer {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buf;
}
