import { describe, expect, it, vi } from "vitest";
import type { VoiceSettings } from "../protocol";
import { AWAIT_COMMAND_MS, VoiceController } from "./controller";

const base: VoiceSettings = {
  mode: "wake",
  sensitivity: 0.5,
  wake_word: "jarvis",
  stt_model: "base",
  tts_enabled: true,
  tts_voice: "",
  tts_rate: 1,
  tts_volume: 1,
  speak_replies: "voice",
  barge_in: true,
};

function setup(over: Partial<VoiceSettings> = {}, replies: string[] = []) {
  let clock = 1000;
  const deps = {
    transcribe: vi.fn(async (_pcm: ArrayBuffer, _rate: number) => replies.shift() ?? ""),
    send: vi.fn(() => true),
    stop: vi.fn(),
    isBusy: vi.fn(() => false),
    speak: vi.fn(() => true),
    cancelSpeech: vi.fn(),
    onChange: vi.fn(),
    now: () => clock,
  };
  const c = new VoiceController({ ...base, ...over }, deps);
  c.started();
  const say = () => c.handle(new Float32Array(16000));
  return { c, deps, say, tick: (ms: number) => (clock += ms) };
}

describe("VoiceController", () => {
  it("modo activación: solo actúa con la palabra y envía la orden", async () => {
    const { c, deps, say } = setup({}, ["Le conté que Jarvis es genial", "JARVIS, abrí la calculadora"]);
    await say();
    expect(deps.send).not.toHaveBeenCalled();
    expect(c.state.heard).toBe("");
    await say();
    expect(deps.send).toHaveBeenCalledWith("abrí la calculadora");
    expect(deps.transcribe.mock.calls[0][1]).toBe(16000);
    expect((deps.transcribe.mock.calls[0][0] as ArrayBuffer).byteLength).toBe(32000);
  });

  it("«JARVIS» solo espera la orden durante unos segundos", async () => {
    const { c, deps, say, tick } = setup({}, ["Jarvis.", "¿qué hora es?", "Jarvis", "otra cosa"]);
    await say();
    expect(c.state.phase).toBe("awaiting");
    await say();
    expect(deps.send).toHaveBeenLastCalledWith("¿qué hora es?");
    await say();
    tick(AWAIT_COMMAND_MS + 1);
    c.frame(new Float32Array(512));
    expect(c.state.phase).toBe("listening");
    await say();
    expect(deps.send).toHaveBeenCalledTimes(1);
  });

  it("continuo y pulsar envían todo; el silencio no envía nada", async () => {
    const { deps, say } = setup({ mode: "continuous" }, ["", "Hola"]);
    await say();
    await say();
    expect(deps.send.mock.calls).toEqual([["Hola"]]);
  });

  it("«detente» cancela; ocupado no envía", async () => {
    const { c, deps, say } = setup({}, ["Jarvis, detente", "Jarvis, abrí Spotify"]);
    deps.isBusy.mockReturnValue(true);
    await say();
    expect(deps.stop).toHaveBeenCalled();
    await say();
    expect(deps.send).not.toHaveBeenCalled();
    expect(c.state.error).toMatch(/ocupado/);
  });

  it("lee la respuesta según la preferencia", () => {
    const { c, deps } = setup({ speak_replies: "voice" });
    c.turnFinished("Respuesta escrita");
    expect(deps.speak).not.toHaveBeenCalled();
    const always = setup({ speak_replies: "always" });
    always.c.turnFinished("Hola");
    expect(always.deps.speak).toHaveBeenCalledWith("Hola");
    const silent = setup({ speak_replies: "always", tts_enabled: false });
    silent.c.turnFinished("Hola");
    expect(silent.deps.speak).not.toHaveBeenCalled();
  });

  it("después de una orden por voz, responde en voz", async () => {
    const { c, deps, say } = setup({}, ["Jarvis, ¿qué tal?"]);
    await say();
    c.turnFinished("Muy bien");
    expect(deps.speak).toHaveBeenCalledWith("Muy bien");
    c.turnFinished("Otra respuesta");
    expect(deps.speak).toHaveBeenCalledTimes(1);
  });

  it("sin interrupción ignora lo que oye mientras habla", async () => {
    const { c, deps, say } = setup({ barge_in: false, mode: "continuous" }, ["eco de la voz"]);
    c.setSpeaking(true);
    await say();
    expect(deps.transcribe).not.toHaveBeenCalled();
    c.setSpeaking(false);
  });

  it("descarta transcripciones de un micrófono ya cerrado y muestra errores", async () => {
    let release: (t: string) => void = () => {};
    const { c, deps } = setup({ mode: "continuous" });
    deps.transcribe.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const p = c.handle(new Float32Array(16000));
    c.stopped();
    release("hola");
    await p;
    expect(deps.send).not.toHaveBeenCalled();
    expect(c.state.phase).toBe("off");
    c.started();
    deps.transcribe.mockRejectedValueOnce(new Error("Modelo no disponible"));
    await c.handle(new Float32Array(16000));
    expect(c.state).toMatchObject({ phase: "listening", error: "Modelo no disponible" });
  });
});

describe("pulsar para hablar", () => {
  it("al soltar transcribe y envía aunque el micrófono ya esté cerrado", async () => {
    const { c, deps } = setup({ mode: "push" }, ["abrí la calculadora"]);
    const loud = new Float32Array(512).map((_, i) => 0.3 * Math.sin(i / 3));
    for (let i = 0; i < 20; i++) c.frame(new Float32Array(512));
    for (let i = 0; i < 30; i++) c.frame(loud);
    for (let i = 0; i < 40; i++) c.frame(new Float32Array(512)); // una pausa no corta la frase
    expect(deps.transcribe).not.toHaveBeenCalled();
    const done = c.flush();
    c.stopped("", true);
    expect(c.state.phase).toBe("transcribing");
    await done;
    expect(deps.send).toHaveBeenCalledWith("abrí la calculadora");
    expect(c.state.phase).toBe("off");
  });
});
