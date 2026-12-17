"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizontal, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useServerAction } from "@/hooks/use-server-action";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { askNexusAction, clearNexusHistoryAction, type AiMessage } from "./actions";

const SUGGESTIONS = [
  "¿Cuánto vendí hoy y cómo viene comparado con ayer?",
  "¿Qué productos tengo que reponer?",
  "¿Cuáles fueron los 10 productos más vendidos este mes?",
  "¿Cuánto le debo a cada proveedor?",
  "¿En qué horario vendo más?",
  "¿Qué productos no se vendieron en los últimos 30 días?",
];

export function NexusChat({ initial, timezone }: { initial: AiMessage[]; timezone: string }) {
  const [messages, setMessages] = useState<AiMessage[]>(initial);
  const [question, setQuestion] = useState("");
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const ask = useServerAction(askNexusAction, {
    onSuccess: (m) => {
      setMessages((prev) => [...prev, m]);
      setQuestion("");
    },
  });
  const clear = useServerAction(clearNexusHistoryAction, { onSuccess: () => setMessages([]) });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pendingQuestion]);

  async function send(text: string) {
    const q = text.trim();
    if (q.length < 2 || ask.pending) return;
    setPendingQuestion(q);
    await ask.run(q);
    setPendingQuestion(null);
  }

  return (
    <div className="grid gap-4">
      {messages.length === 0 && !pendingQuestion ? (
        <div className="rounded-xl border border-dashed border-border p-6 text-center">
          <Sparkles className="mx-auto mb-2 size-8 text-primary" />
          <p className="font-medium">Preguntale a NEXUS AI sobre tu negocio</p>
          <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">
            Consulta tus ventas, stock, caja, proveedores y finanzas reales. Solo lee datos: no vende, no cobra ni modifica el inventario.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                disabled={ask.pending}
                className="rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          {messages.map((m) => (
            <div key={m.id} className="grid gap-2">
              <Bubble who="user" text={m.question} meta={formatDateTime(m.created_at, timezone)} />
              <Bubble who="ai" text={m.answer} tone={m.status === "refused" ? "muted" : "default"} />
            </div>
          ))}
          {pendingQuestion ? (
            <div className="grid gap-2">
              <Bubble who="user" text={pendingQuestion} />
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Consultando tus datos…
              </div>
            </div>
          ) : null}
        </div>
      )}
      <div ref={endRef} />

      <form
        className="sticky bottom-2 grid gap-2 rounded-xl border border-border bg-card p-3 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          send(question);
        }}
      >
        <Textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(question);
            }
          }}
          placeholder="Ej.: ¿Cuánto gané esta semana? ¿Qué se vence pronto?"
          maxLength={1000}
          rows={2}
          aria-label="Pregunta para NEXUS AI"
          disabled={ask.pending}
        />
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={messages.length === 0 || clear.pending || ask.pending}
            onClick={() => {
              if (confirm("¿Borrar tu historial de consultas?")) clear.run();
            }}
          >
            <Trash2 /> Borrar historial
          </Button>
          <Button type="submit" disabled={ask.pending || question.trim().length < 2}>
            {ask.pending ? <Loader2 className="animate-spin" /> : <SendHorizontal />} Preguntar
          </Button>
        </div>
      </form>
    </div>
  );
}

function Bubble({ who, text, meta, tone = "default" }: { who: "user" | "ai"; text: string; meta?: string; tone?: "default" | "muted" }) {
  return (
    <div className={cn("flex", who === "user" ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[min(42rem,90%)] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
          who === "user" ? "bg-primary text-primary-foreground" : "border border-border bg-card",
          tone === "muted" && "text-muted-foreground",
        )}
      >
        {who === "ai" ? (
          <span className="mb-1 flex items-center gap-1 text-xs font-medium text-primary">
            <Sparkles className="size-3" /> NEXUS AI
          </span>
        ) : null}
        {text}
        {meta ? <span className="mt-1 block text-right text-[11px] opacity-70">{meta}</span> : null}
      </div>
    </div>
  );
}
