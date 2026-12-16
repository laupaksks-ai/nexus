// Voz de JARVIS en la interfaz: abre el micrófono solo cuando hace falta,
// transcribe con el núcleo (Whisper local) y lee las respuestas con las voces de Windows.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useCore } from "./core-context";
import type { VoiceSettings } from "./protocol";
import { CAPTURE_RATE, MicCapture } from "./voice/capture";
import { VoiceController, type VoiceView } from "./voice/controller";
import { Speaker, speechAvailable } from "./voice/speech";

interface VoiceContextValue {
  settings: VoiceSettings | null;
  view: VoiceView;
  /** El micrófono está abierto en este momento. */
  micOpen: boolean;
  /** Pausa temporal de la escucha (no cambia la configuración). */
  paused: boolean;
  setPaused: (v: boolean) => void;
  /** Modo pulsar para hablar. */
  recording: boolean;
  toggleRecording: () => void;
  speak: (text: string) => void;
  cancelSpeech: () => void;
  ttsAvailable: boolean;
  reload: () => void;
}

const VoiceContext = createContext<VoiceContextValue | null>(null);
const OFF_VIEW: VoiceView = { phase: "off", speaking: false, heard: "", error: "" };

export function VoiceProvider({ children }: { children: ReactNode }) {
  const { api, link, state, chat, send, stop, subscribe } = useCore();
  const [settings, setSettings] = useState<VoiceSettings | null>(null);
  const [language, setLanguage] = useState<"es" | "en">("es");
  const [view, setView] = useState<VoiceView>(OFF_VIEW);
  const [paused, setPaused] = useState(false);
  const [recording, setRecording] = useState(false);
  const [micOpen, setMicOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const busyRef = useRef(false);
  busyRef.current = chat.status !== "idle" || !!chat.background;
  const live = useRef({ api, send, stop, settings, language });
  live.current = { api, send, stop, settings, language };

  const speaker = useMemo(() => new Speaker(), []);
  const controllerRef = useRef<VoiceController | null>(null);

  // Preferencias de voz: se recargan cuando cambia el estado del núcleo (p. ej. tras guardar la configuración).
  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    api
      .settings()
      .then((s) => {
        if (cancelled) return;
        setSettings(s.voice);
        setLanguage(s.language);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [api, state, reloadTick]);

  const speak = useCallback(
    (text: string) => {
      const s = live.current.settings;
      if (!s) return;
      speaker.speak(text, { voice: s.tts_voice, rate: s.tts_rate, volume: s.tts_volume, language: live.current.language });
    },
    [speaker],
  );
  const cancelSpeech = useCallback(() => speaker.cancel(), [speaker]);

  if (!controllerRef.current && settings) {
    controllerRef.current = new VoiceController(settings, {
      transcribe: async (pcm, rate) => {
        const client = live.current.api;
        if (!client) throw new Error("No hay conexión con el núcleo.");
        return (await client.transcribe(pcm, rate)).text;
      },
      send: (text) => live.current.send(text),
      stop: () => live.current.stop(),
      isBusy: () => busyRef.current,
      speak: (text) => {
        speak(text);
        return true;
      },
      cancelSpeech: () => speaker.cancel(),
      onChange: setView,
    });
  }
  const controller = controllerRef.current;

  useEffect(() => {
    if (controller && settings) controller.updateSettings(settings);
  }, [controller, settings]);

  useEffect(() => {
    speaker.onStateChange = (speaking) => controllerRef.current?.setSpeaking(speaking);
    return () => speaker.cancel();
  }, [speaker]);

  // Silencio inmediato si se desactiva la voz.
  useEffect(() => {
    if (settings && !settings.tts_enabled) speaker.cancel();
  }, [settings, speaker]);

  // ¿Debe estar abierto el micrófono?
  const mode = settings?.mode ?? "off";
  const wantMic =
    link === "online" && !!controller && ((mode === "push" && recording) || ((mode === "wake" || mode === "continuous") && !paused));

  useEffect(() => {
    if (!wantMic || !controller) return;
    let mic: MicCapture | null = null;
    let closed = false;
    MicCapture.open((frame) => controller.frame(frame))
      .then((m) => {
        if (closed) {
          m.close();
          return;
        }
        mic = m;
        setMicOpen(true);
        controller.started();
      })
      .catch((e: Error) => {
        if (!closed) controller.stopped(e.message);
        setRecording(false);
      });
    return () => {
      closed = true;
      if (mic) {
        // Pulsar para hablar: la frase en curso se transcribe al soltar. Pausar la escucha la descarta.
        const push = live.current.settings?.mode === "push";
        if (push) void controller.flush();
        mic.close();
        controller.stopped("", push);
      }
      setMicOpen(false);
    };
  }, [wantMic, controller]);

  useEffect(() => {
    if (mode !== "push") setRecording(false);
  }, [mode]);

  // Fin de turno: se arma el texto final con los eventos del núcleo (sin depender de cuándo
  // React vuelve a pintar) y, si corresponde, JARVIS lo lee en voz alta.
  useEffect(() => {
    if (!controller) return;
    let text = "";
    return subscribe((event) => {
      if ("background" in event && event.background) return; // rutinas: nunca se leen
      if (event.type === "assistant_delta") text += event.text;
      else if (event.type === "tool_call") text = ""; // solo se lee lo dicho después de las herramientas
      else if (event.type === "assistant_done" || event.type === "error") {
        controller.turnFinished(event.type === "assistant_done" ? text : "");
        text = "";
      }
    });
  }, [controller, subscribe]);

  const toggleRecording = useCallback(() => setRecording((r) => !r), []);
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const value: VoiceContextValue = {
    settings,
    view,
    micOpen,
    paused,
    setPaused,
    recording,
    toggleRecording,
    speak,
    cancelSpeech,
    ttsAvailable: speechAvailable(),
    reload,
  };
  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): VoiceContextValue {
  const ctx = useContext(VoiceContext);
  if (!ctx) throw new Error("useVoice fuera de VoiceProvider");
  return ctx;
}

export { CAPTURE_RATE };
