// Lógica de la voz de JARVIS, independiente de React y del hardware:
// recibe bloques de audio, decide qué frases transcribir, interpreta la palabra
// de activación y entrega las órdenes. El micrófono y la síntesis se inyectan.

import type { VoiceSettings } from "../protocol";
import { Segmenter, toPcm16 } from "./vad";
import { isStopCommand, matchWake } from "./wake";

export type VoicePhase =
  | "off" // sin micrófono
  | "listening" // micrófono abierto, esperando voz
  | "hearing" // hay alguien hablando
  | "transcribing"
  | "awaiting"; // oyó "JARVIS" y espera la orden

export interface VoiceView {
  phase: VoicePhase;
  speaking: boolean;
  heard: string; // última transcripción útil
  error: string;
}

export interface VoiceDeps {
  transcribe: (pcm: ArrayBuffer, rate: number) => Promise<string>;
  /** Envía la orden al chat; false si no se pudo (desconectado, ocupado). */
  send: (text: string) => boolean;
  stop: () => void;
  isBusy: () => boolean;
  speak: (text: string) => boolean;
  cancelSpeech: () => void;
  onChange: (view: VoiceView) => void;
  now?: () => number;
}

export const AWAIT_COMMAND_MS = 8000;
const SPEAKING_BOOST = 3; // el umbral sube mientras JARVIS habla para no oírse a sí mismo

export class VoiceController {
  private segmenter: Segmenter;
  private view: VoiceView = { phase: "off", speaking: false, heard: "", error: "" };
  private awaitingUntil = 0;
  private voiceTurn = false;
  private pending = 0; // transcripciones en curso
  private generation = 0; // invalida transcripciones de una sesión de micrófono anterior
  private active = false;

  constructor(
    private settings: VoiceSettings,
    private readonly deps: VoiceDeps,
    private readonly rate = 16000,
  ) {
    this.segmenter = this.makeSegmenter();
  }

  private makeSegmenter(): Segmenter {
    // Pulsar para hablar: la frase termina al soltar el botón, no con una pausa.
    const push = this.settings.mode === "push";
    return new Segmenter({ sampleRate: this.rate, sensitivity: this.settings.sensitivity, hangoverMs: push ? 60000 : 700 });
  }

  get state(): VoiceView {
    return this.view;
  }

  private set(patch: Partial<VoiceView>): void {
    this.view = { ...this.view, ...patch };
    this.deps.onChange(this.view);
  }

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  updateSettings(settings: VoiceSettings): void {
    const modeChanged = settings.mode !== this.settings.mode;
    this.settings = settings;
    if (modeChanged) this.segmenter = this.makeSegmenter();
    else this.segmenter.setSensitivity(settings.sensitivity);
  }

  /** El micrófono se abrió. */
  started(): void {
    this.segmenter.reset();
    this.generation++;
    this.active = true;
    this.set({ phase: "listening", error: "" });
  }

  /**
   * El micrófono se cerró (o no se pudo abrir). Con `keepPending` las frases que ya
   * se están transcribiendo se siguen procesando (al soltar «pulsar para hablar»).
   */
  stopped(error = "", keepPending = false): void {
    this.segmenter.reset();
    if (!keepPending) this.generation++;
    this.active = false;
    this.awaitingUntil = 0;
    this.set({ phase: this.pending > 0 && keepPending ? "transcribing" : "off", error });
  }

  setSpeaking(speaking: boolean): void {
    this.segmenter.boost = speaking ? SPEAKING_BOOST : 1;
    this.set({ speaking });
  }

  frame(samples: Float32Array): void {
    if (this.view.phase === "off") return;
    if (this.view.phase === "awaiting" && this.now() > this.awaitingUntil) this.set({ phase: "listening" });
    for (const ev of this.segmenter.push(samples)) {
      if (ev.type === "speech_start") {
        if (this.view.speaking && this.settings.barge_in) this.deps.cancelSpeech();
        if (this.view.phase !== "awaiting" && this.view.phase !== "transcribing") this.set({ phase: "hearing" });
      } else if (ev.type === "segment") {
        void this.handle(ev.samples);
      } else if (this.view.phase === "hearing") {
        this.set({ phase: "listening" });
      }
    }
  }

  /** Modo pulsar para hablar: soltar el botón cierra la frase en curso. */
  flush(): Promise<void> {
    const work = this.segmenter
      .flush()
      .filter((e) => e.type === "segment")
      .map((e) => this.handle(e.samples));
    return Promise.all(work).then(() => undefined);
  }

  async handle(samples: Float32Array): Promise<void> {
    // Sin interrupción, lo que se oye mientras JARVIS habla es su propia voz o se ignora.
    if (this.view.speaking && !this.settings.barge_in) {
      if (this.view.phase === "hearing") this.set({ phase: "listening" });
      return;
    }
    const gen = this.generation;
    this.pending++;
    const before = this.view.phase === "awaiting" ? "awaiting" : "listening";
    this.set({ phase: "transcribing" });
    let text = "";
    try {
      text = (await this.deps.transcribe(toPcm16(samples), this.rate)).trim();
    } catch (e) {
      this.pending--;
      if (gen === this.generation) this.set({ phase: this.active ? before : "off", error: (e as Error).message });
      return;
    }
    this.pending--;
    if (gen !== this.generation) return; // el micrófono se cerró mientras tanto
    this.set({ phase: this.active ? before : "off", error: "" });
    if (text) this.route(text);
  }

  private route(text: string): void {
    const mode = this.settings.mode;
    if (mode === "wake") {
      const awaiting = this.view.phase === "awaiting" && this.now() <= this.awaitingUntil;
      const m = matchWake(text, this.settings.wake_word);
      if (!m.matched && !awaiting) return; // conversación ajena: se descarta sin mostrarla
      const command = m.matched ? m.command : text;
      if (!command) {
        this.awaitingUntil = this.now() + AWAIT_COMMAND_MS;
        this.set({ phase: "awaiting", heard: text });
        return;
      }
      this.awaitingUntil = 0;
      if (this.active) this.set({ phase: "listening" });
      this.deliver(command);
      return;
    }
    this.deliver(text);
  }

  private deliver(command: string): void {
    this.set({ heard: command });
    if (isStopCommand(command)) {
      this.deps.cancelSpeech();
      if (this.deps.isBusy()) this.deps.stop();
      return;
    }
    if (this.deps.isBusy()) {
      this.set({ error: "JARVIS está ocupado; decí «JARVIS, detente» para cancelar." });
      return;
    }
    this.deps.cancelSpeech();
    if (this.deps.send(command)) this.voiceTurn = true;
    else this.set({ error: "No se pudo enviar la orden: el núcleo no está conectado." });
  }

  /** Terminó un turno del asistente: decide si leer la respuesta en voz alta. */
  turnFinished(text: string): void {
    const byVoice = this.voiceTurn;
    this.voiceTurn = false;
    const s = this.settings;
    if (!s.tts_enabled || !text.trim()) return;
    if (s.speak_replies === "always" || (s.speak_replies === "voice" && byVoice)) this.deps.speak(text);
  }

  get transcribing(): boolean {
    return this.pending > 0;
  }
}
