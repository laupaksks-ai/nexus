// Controles de voz de la pantalla de inicio: micrófono y estado de la escucha.
import { Mic, MicOff, VolumeX } from "lucide-react";
import { useEffect } from "react";
import { useVoice } from "../lib/voice-context";

/** Botón del micrófono junto al cuadro de texto. No aparece si la voz está desactivada. */
export function MicButton({ disabled }: { disabled: boolean }) {
  const { settings, recording, toggleRecording, paused, setPaused, micOpen } = useVoice();
  const mode = settings?.mode ?? "off";

  // Ctrl+Espacio: pulsar para hablar sin usar el ratón.
  useEffect(() => {
    if (mode !== "push") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.code === "Space" && !disabled) {
        e.preventDefault();
        toggleRecording();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, disabled, toggleRecording]);

  if (mode === "off") return null;
  if (mode === "push")
    return (
      <button
        type="button"
        className={`btn icon mic-btn${recording ? " recording" : ""}`}
        onClick={toggleRecording}
        disabled={disabled && !recording}
        aria-pressed={recording}
        aria-label={recording ? "Terminar de hablar" : "Hablar (Ctrl+Espacio)"}
        title={recording ? "Terminar de hablar" : "Hablar (Ctrl+Espacio)"}
      >
        <Mic size={17} />
      </button>
    );
  return (
    <button
      type="button"
      className={`btn icon mic-btn${micOpen ? " live" : ""}`}
      onClick={() => setPaused(!paused)}
      aria-pressed={!paused}
      aria-label={paused ? "Reanudar la escucha" : "Pausar la escucha"}
      title={paused ? "Reanudar la escucha" : "Pausar la escucha"}
    >
      {paused ? <MicOff size={17} /> : <Mic size={17} />}
    </button>
  );
}

/** Línea de estado bajo el núcleo: qué está oyendo JARVIS. */
export function VoiceStatus() {
  const { settings, view, micOpen, paused, recording, cancelSpeech } = useVoice();
  const mode = settings?.mode ?? "off";
  if (mode === "off" && !view.speaking) return null;
  const wake = settings?.wake_word?.toUpperCase() || "JARVIS";

  let text: string;
  if (view.phase === "transcribing") text = "Transcribiendo…";
  else if (view.phase === "awaiting") text = "¿Sí? Te escucho.";
  else if (view.phase === "hearing") text = "Oyendo…";
  else if (micOpen && mode === "wake") text = `Decí «${wake}» y tu orden`;
  else if (micOpen && mode === "continuous") text = "Escuchando todo lo que digas";
  else if (micOpen && recording) text = "Hablá ahora; tocá el micrófono para terminar";
  else if (mode === "push") text = "Tocá el micrófono o pulsá Ctrl+Espacio para hablar";
  else if (paused) text = "Escucha en pausa";
  else text = "Micrófono cerrado";

  return (
    <div className="voice-status" aria-live="polite">
      <div className="voice-line">
        <span className={`mic-dot${micOpen ? " on" : ""}`} aria-hidden />
        <span>{text}</span>
        {view.speaking && (
          <button type="button" className="btn small ghost" onClick={cancelSpeech}>
            <VolumeX size={13} /> Callar
          </button>
        )}
      </div>
      {view.heard && !view.error && <div className="voice-heard">«{view.heard}»</div>}
      {view.error && <div className="voice-error">{view.error}</div>}
    </div>
  );
}
