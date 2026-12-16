import { ArrowUp, KeyRound, Plus, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CoreOrb, type OrbMode } from "../components/CoreOrb";
import { SourceList } from "../components/SourceList";
import { ToolCard } from "../components/ToolCard";
import { MicButton, VoiceStatus } from "../components/VoiceControls";
import { useCore } from "../lib/core-context";
import { LEVEL_LABEL, STATUS_LABEL } from "../lib/labels";
import { useVoice } from "../lib/voice-context";

const SUGGESTIONS = ["Buenos días, JARVIS", "¿Cómo está el sistema?", "¿Qué procesos consumen más memoria?"];

export function HomeView({ onOpenSettings }: { onOpenSettings: () => void }) {
  const { chat, link, state, send, stop, newConversation } = useCore();
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = chat.status !== "idle";
  const { view: voice } = useVoice();
  const mode: OrbMode =
    link !== "online"
      ? "offline"
      : chat.status !== "idle"
        ? chat.status
        : voice.speaking
          ? "speaking"
          : voice.phase === "hearing" || voice.phase === "awaiting" || voice.phase === "transcribing"
            ? "listening"
            : "idle";
  const enabledAgents = state?.agents.filter((a) => a.enabled && a.available) ?? [];

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.items]);

  const submit = (text = draft) => {
    if (busy || link !== "online") return;
    if (send(text)) setDraft("");
    inputRef.current?.focus();
  };

  return (
    <div className="home">
      <section className="core-column" aria-label="Estado de JARVIS">
        <div className="orb-wrap">
          <CoreOrb mode={mode} size={340} />
          <div className={`orb-status mode-${mode}`}>
            <span className="orb-status-dot" />
            {STATUS_LABEL[mode]}
          </div>
        </div>
        <VoiceStatus />
        <div className="readouts">
          <div className="readout">
            <span className="readout-k">Modelo</span>
            <span className="readout-v mono">{state?.llm.model ?? "—"}</span>
          </div>
          <div className="readout">
            <span className="readout-k">Autonomía</span>
            <span className="readout-v">
              Nivel {state?.autonomy_level ?? "—"} · {state ? LEVEL_LABEL[state.autonomy_level].name : ""}
            </span>
          </div>
          <div className="readout">
            <span className="readout-k">Agentes activos</span>
            <span className="readout-v">{enabledAgents.map((a) => a.name).join(", ") || "Ninguno"}</span>
          </div>
        </div>
      </section>

      <section className="chat-panel" aria-label="Conversación">
        <header className="chat-head">
          <div>
            <div className="eyebrow">Conversación</div>
            <h1 className="chat-title">{chat.title || "Nueva conversación"}</h1>
          </div>
          <button type="button" className="btn ghost small" onClick={newConversation} disabled={busy}>
            <Plus size={15} /> Nueva
          </button>
        </header>

        {state && !state.llm.configured && (
          <div className="banner">
            <KeyRound size={16} />
            <span>Para conversar, guarda tu clave de API de Claude.</span>
            <button type="button" className="btn small primary" onClick={onOpenSettings}>
              Configurar
            </button>
          </div>
        )}

        <div className="messages" ref={listRef} aria-live="polite">
          {chat.items.length === 0 && (
            <div className="empty-chat">
              <p>¿En qué puedo ayudarte?</p>
              <div className="suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => submit(s)} disabled={busy || link !== "online"}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {chat.items.map((item) => {
            if (item.kind === "user")
              return (
                <div key={item.id} className="msg msg-user">
                  {item.text}
                </div>
              );
            if (item.kind === "assistant")
              return (
                <div key={item.id} className={`msg msg-assistant${item.streaming ? " streaming" : ""}`}>
                  {item.text}
                  {item.sources && <SourceList sources={item.sources} />}
                </div>
              );
            if (item.kind === "tool") return <ToolCard key={item.id} item={item} />;
            return (
              <div key={item.id} className={`notice notice-${item.level}`}>
                {item.text}
              </div>
            );
          })}
          {chat.status === "thinking" && chat.items.at(-1)?.kind !== "assistant" && (
            <div className="thinking-row">
              <span />
              <span />
              <span />
            </div>
          )}
        </div>

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <textarea
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={link === "online" ? "Escribe una instrucción…" : "Esperando al núcleo…"}
            rows={1}
            maxLength={20000}
            aria-label="Mensaje para JARVIS"
          />
          <MicButton disabled={busy || link !== "online"} />
          {busy ? (
            <button type="button" className="btn danger icon" onClick={stop} aria-label="Detener">
              <Square size={16} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" className="btn primary icon" disabled={!draft.trim() || link !== "online"} aria-label="Enviar">
              <ArrowUp size={18} />
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
