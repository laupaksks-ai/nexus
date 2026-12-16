// Configuración → Voz.
import { Mic, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Toggle } from "../components/Toggle";
import type { VoiceStatus } from "../lib/api";
import { useCore } from "../lib/core-context";
import type { RuntimeSettings, VoiceSettings } from "../lib/protocol";
import { useVoice } from "../lib/voice-context";
import { listVoices, speechAvailable } from "../lib/voice/speech";

const MODES: { id: VoiceSettings["mode"]; label: string; detail: string }[] = [
  { id: "off", label: "Desactivada", detail: "El micrófono nunca se abre." },
  { id: "push", label: "Pulsar para hablar", detail: "El micrófono se abre solo mientras grabás (botón o Ctrl+Espacio)." },
  { id: "wake", label: "Palabra de activación", detail: "Escucha de forma continua y actúa solo cuando oye la palabra." },
  { id: "continuous", label: "Conversación continua", detail: "Todo lo que digas se envía como mensaje." },
];

const STT: { id: VoiceSettings["stt_model"]; label: string }[] = [
  { id: "tiny", label: "Tiny — muy rápido, menos preciso (~75 MB)" },
  { id: "base", label: "Base — rápido (~145 MB)" },
  { id: "small", label: "Small — equilibrado (~470 MB)" },
  { id: "medium", label: "Medium — más preciso y lento (~1,5 GB)" },
];

const SAMPLE = {
  es: "Hola, soy JARVIS. Así sueno con esta configuración.",
  en: "Hello, I am JARVIS. This is how I sound with these settings.",
};

export function VoiceSection({
  settings,
  onSave,
}: {
  settings: RuntimeSettings;
  onSave: (p: Partial<RuntimeSettings>, ok?: string) => Promise<void>;
}) {
  const { api } = useCore();
  const voiceCtx = useVoice();
  const v = settings.voice;
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => listVoices(settings.language));
  const [wake, setWake] = useState(v.wake_word);

  useEffect(() => {
    if (!api) return;
    api.voiceStatus().then(setStatus).catch(() => setStatus(null));
  }, [api, v.stt_model]);

  // Windows carga la lista de voces de forma asíncrona.
  useEffect(() => {
    if (!speechAvailable()) return;
    const update = () => setVoices(listVoices(settings.language));
    update();
    window.speechSynthesis.addEventListener("voiceschanged", update);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", update);
  }, [settings.language]);

  const save = async (patch: Partial<VoiceSettings>, ok?: string) => {
    await onSave({ voice: { ...v, ...patch } }, ok);
    voiceCtx.reload();
  };

  const notDownloaded = status && !status.downloaded.includes(v.stt_model);

  return (
    <section className="panel">
      <h2 className="panel-title">
        <Mic size={16} /> Voz
      </h2>

      <div className="levels levels-4" role="radiogroup" aria-label="Modo de escucha">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={v.mode === m.id}
            className={`level-card${v.mode === m.id ? " active" : ""}`}
            onClick={() => void save({ mode: m.id }, `Modo de voz: ${m.label}`)}
          >
            <span className="level-name">{m.label}</span>
            <span className="level-detail">{m.detail}</span>
          </button>
        ))}
      </div>

      {status && !status.available && (
        <div className="banner banner-error">
          <span>El reconocimiento de voz no está disponible: {status.error}</span>
        </div>
      )}

      <div className="grid-2">
        <label className="field">
          <span className="field-label">Modelo de reconocimiento (Whisper, en este equipo)</span>
          <select value={v.stt_model} onChange={(e) => void save({ stt_model: e.target.value as VoiceSettings["stt_model"] })}>
            {STT.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
                {status?.downloaded.includes(m.id) ? " · descargado" : ""}
              </option>
            ))}
          </select>
          {notDownloaded && (
            <span className="muted small">Se descarga una sola vez la primera vez que hables; después funciona sin internet.</span>
          )}
        </label>
        <label className="field">
          <span className="field-label">Palabra de activación</span>
          <div className="inline-form">
            <input value={wake} maxLength={30} onChange={(e) => setWake(e.target.value)} />
            <button
              type="button"
              className="btn small ghost"
              disabled={wake.trim() === v.wake_word || wake.trim().length < 2}
              onClick={() => void save({ wake_word: wake.trim() }, "Palabra de activación guardada")}
            >
              Guardar
            </button>
          </div>
        </label>
      </div>

      <label className="field spaced">
        <span className="field-label">Sensibilidad del micrófono ({Math.round(v.sensitivity * 100)} %)</span>
        <div className="range-row">
          <span className="muted small">Ignora ruidos</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            defaultValue={v.sensitivity}
            onPointerUp={(e) => void save({ sensitivity: Number((e.target as HTMLInputElement).value) })}
            onKeyUp={(e) => void save({ sensitivity: Number((e.target as HTMLInputElement).value) })}
            aria-label="Sensibilidad del micrófono"
          />
          <span className="muted small">Oye voces bajas</span>
        </div>
      </label>

      <h3 className="sub-title">
        <Volume2 size={14} /> Respuestas habladas
      </h3>
      {!speechAvailable() && <p className="muted small">Este entorno no ofrece síntesis de voz.</p>}
      <div className="agents">
        <div className="agent-row">
          <div>
            <div className="agent-name">Voz de JARVIS</div>
            <div className="muted small">Desactivada = modo silencioso: JARVIS solo responde por escrito.</div>
          </div>
          <Toggle
            checked={v.tts_enabled}
            label="Voz de JARVIS"
            onChange={(on) => void save({ tts_enabled: on }, on ? "Voz activada" : "Modo silencioso")}
          />
        </div>
        <div className="agent-row">
          <div>
            <div className="agent-name">Interrumpir al hablar</div>
            <div className="muted small">Si empezás a hablar mientras JARVIS habla, se calla y te escucha.</div>
          </div>
          <Toggle checked={v.barge_in} label="Interrumpir al hablar" onChange={(on) => void save({ barge_in: on })} />
        </div>
      </div>
      <div className="grid-2">
        <label className="field">
          <span className="field-label">Leer las respuestas</span>
          <select value={v.speak_replies} onChange={(e) => void save({ speak_replies: e.target.value as VoiceSettings["speak_replies"] })}>
            <option value="voice">Solo cuando le hablé por voz</option>
            <option value="always">Siempre</option>
            <option value="never">Nunca</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">Voz del sistema</span>
          <select value={v.tts_voice} onChange={(e) => void save({ tts_voice: e.target.value })}>
            <option value="">Automática ({settings.language === "es" ? "español" : "inglés"})</option>
            {voices.map((voice) => (
              <option key={voice.name} value={voice.name}>
                {voice.name} · {voice.lang}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Velocidad ({v.tts_rate.toFixed(2)}×)</span>
          <input
            type="range"
            min={0.5}
            max={2}
            step={0.05}
            defaultValue={v.tts_rate}
            onPointerUp={(e) => void save({ tts_rate: Number((e.target as HTMLInputElement).value) })}
            onKeyUp={(e) => void save({ tts_rate: Number((e.target as HTMLInputElement).value) })}
            aria-label="Velocidad de la voz"
          />
        </label>
        <label className="field">
          <span className="field-label">Volumen ({Math.round(v.tts_volume * 100)} %)</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            defaultValue={v.tts_volume}
            onPointerUp={(e) => void save({ tts_volume: Number((e.target as HTMLInputElement).value) })}
            onKeyUp={(e) => void save({ tts_volume: Number((e.target as HTMLInputElement).value) })}
            aria-label="Volumen de la voz"
          />
        </label>
      </div>
      <div className="field-row">
        <button
          type="button"
          className="btn small ghost"
          disabled={!speechAvailable() || !v.tts_enabled}
          onClick={() => voiceCtx.speak(SAMPLE[settings.language])}
        >
          <Volume2 size={14} /> Probar voz
        </button>
        <span className="muted small">El audio del micrófono se transcribe en este equipo y no se guarda.</span>
      </div>
    </section>
  );
}
