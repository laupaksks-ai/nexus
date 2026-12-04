"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, BrainCircuit, CheckCircle2, CircleAlert, Database, Loader2, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LogoMark } from "@/components/brand/logo";
import { Markdown } from "@/modules/ai/markdown";
import { cn } from "@/lib/utils";

const TOOL_LABELS: Record<string, string> = {
  get_business_summary: "Indicadores del período",
  get_monthly_trend: "Evolución mensual",
  get_product_performance: "Rentabilidad por producto",
  get_expense_breakdown: "Gastos por categoría",
  get_customer_insights: "Análisis de clientes",
  get_inventory_status: "Estado del inventario",
  get_opportunities: "Detector de oportunidades",
  get_forecast: "Modelo de estimación",
};

const SUGGESTIONS = [
  "¿Cuánto gané este mes?",
  "¿Qué producto me genera más beneficios?",
  "¿Qué clientes dejaron de comprar?",
  "¿Cómo puedo mejorar mi rentabilidad?",
  "Prepará un informe del último trimestre",
  "¿Por qué cambiaron mis resultados respecto del mes pasado?",
];

function parseError(error: Error | undefined): string | null {
  if (!error) return null;
  try {
    const parsed = JSON.parse(error.message);
    if (parsed?.error) return String(parsed.error);
  } catch {
    /* not JSON */
  }
  return error.message || "No se pudo obtener respuesta.";
}

export function ChatPanel({
  conversationId,
  initialMessages,
  isNew,
  prefill,
  configured,
  orgName,
}: {
  conversationId: string;
  initialMessages: UIMessage[];
  isNew: boolean;
  prefill?: string;
  configured: boolean;
  orgName: string;
}) {
  const router = useRouter();
  const [input, setInput] = useState(prefill ?? "");
  const bottomRef = useRef<HTMLDivElement>(null);
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/ai/chat",
        prepareSendMessagesRequest: ({ messages, id }) => ({ body: { id, message: messages[messages.length - 1] } }),
      }),
    [],
  );
  const { messages, sendMessage, status, error, stop, regenerate, clearError } = useChat({
    id: conversationId,
    messages: initialMessages,
    transport,
    onFinish: () => {
      if (isNew) router.replace(`/ai?c=${conversationId}`, { scroll: false });
      router.refresh();
    },
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, status]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t || busy || !configured) return;
    clearError();
    void sendMessage({ text: t });
    setInput("");
  };

  return (
    <div className="flex h-[calc(100dvh-9rem)] min-h-[480px] flex-col overflow-hidden rounded-xl border border-border bg-card/40">
      <div className="flex-1 overflow-y-auto px-4 py-6 scrollbar-thin sm:px-8">
        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-2xl flex-col items-center pt-6 text-center animate-fade-up">
            <div className="relative mb-5">
              <div className="absolute inset-0 rounded-full bg-primary/40 blur-2xl animate-pulse-glow" />
              <BrainCircuit className="relative size-12 text-primary" />
            </div>
            <h2 className="text-xl font-semibold">¿Qué querés saber de {orgName}?</h2>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              NEXUS AI analiza tus ventas, gastos, clientes e inventario. Cada cifra sale de tus datos registrados; si falta información, te lo dice.
            </p>
            <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={!configured}
                  onClick={() => send(s)}
                  className="cursor-pointer rounded-xl border border-border bg-background/40 px-4 py-3 text-left text-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto grid max-w-3xl gap-6">
            {messages.map((m) => (
              <MessageView key={m.id} message={m} />
            ))}
            {status === "submitted" ? (
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <LogoMark className="size-6" />
                <Loader2 className="size-4 animate-spin" /> Analizando tus datos…
              </div>
            ) : null}
          </div>
        )}
        {error ? (
          <div className="mx-auto mt-6 flex max-w-3xl items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="flex-1">
              <p>{parseError(error)}</p>
              <Button variant="ghost" size="sm" className="mt-2 -ml-2" onClick={() => void regenerate()}>
                <RotateCcw /> Reintentar
              </Button>
            </div>
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      <form
        className="border-t border-border bg-background/60 p-3 backdrop-blur sm:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-input bg-background/80 p-2 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/20">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={configured ? "Preguntá sobre tu negocio…" : "NEXUS AI no está configurado en este servidor"}
            disabled={!configured}
            maxLength={4000}
            rows={1}
            aria-label="Mensaje para NEXUS AI"
            className="max-h-40 min-h-10 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
          />
          {busy ? (
            <Button type="button" size="icon" variant="secondary" onClick={() => void stop()} aria-label="Detener">
              <Square className="size-3.5" />
            </Button>
          ) : (
            <Button type="submit" size="icon" disabled={!input.trim() || !configured} aria-label="Enviar">
              <ArrowUp />
            </Button>
          )}
        </div>
        <p className="mx-auto mt-2 max-w-3xl text-center text-[11px] text-muted-foreground">
          NEXUS AI usa solo los datos de tu empresa y puede equivocarse al interpretarlos. Verificá las decisiones importantes.
        </p>
      </form>
    </div>
  );
}

function MessageView({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return (
      <div className="flex justify-end animate-fade-in">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-primary/90 px-4 py-2.5 text-sm text-primary-foreground shadow-[0_8px_24px_-12px_var(--primary)]">
          {text}
        </div>
      </div>
    );
  }
  const tools = message.parts.filter((p) => p.type.startsWith("tool-")) as { type: string; state: string; toolCallId: string }[];
  return (
    <div className="flex gap-3 animate-fade-in">
      <LogoMark className="mt-0.5 size-7 shrink-0" />
      <div className="min-w-0 flex-1">
        {tools.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {tools.map((t) => {
              const name = t.type.replace(/^tool-/, "");
              const done = t.state === "output-available";
              const failed = t.state === "output-error";
              return (
                <span
                  key={t.toolCallId}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px]",
                    failed ? "border-destructive/30 text-destructive" : "border-border text-muted-foreground",
                  )}
                >
                  {done ? <CheckCircle2 className="size-3 text-success" /> : failed ? <CircleAlert className="size-3" /> : <Database className="size-3 animate-pulse text-primary" />}
                  {TOOL_LABELS[name] ?? name}
                </span>
              );
            })}
          </div>
        ) : null}
        {message.parts.map((p, i) => (p.type === "text" && p.text ? <Markdown key={i}>{p.text}</Markdown> : null))}
      </div>
    </div>
  );
}
