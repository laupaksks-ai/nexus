// Estado de la conversación activa, derivado de los eventos del núcleo.
import type { CoreState, Decision, ServerEvent, Source } from "./protocol";

export type ChatItem =
  | { kind: "user"; id: string; text: string }
  | { kind: "assistant"; id: string; text: string; streaming: boolean; sources?: Source[] }
  | {
      kind: "tool";
      id: string;
      tool: string;
      agent: string | null;
      input: unknown;
      decision: Decision;
      reason: string;
      result: { ok: boolean; summary: string; preview?: string; sources?: Source[] } | null;
    }
  | { kind: "notice"; id: string; level: "error" | "info"; text: string };

export interface PendingConfirm {
  requestId: string;
  tool: string;
  agent: string;
  description: string;
  input: unknown;
  risk: "action" | "sensitive";
  deadline: number;
  routine?: string;
}

export interface ChatState {
  conversationId: string | null;
  title: string;
  items: ChatItem[];
  status: CoreState;
  confirm: PendingConfirm | null;
  // Rutina programada que se está ejecutando en segundo plano (sus eventos no entran al chat).
  background: string | null;
}

export type ChatAction =
  | { type: "event"; event: ServerEvent; now?: number }
  | { type: "local_user"; text: string; id: string }
  | { type: "load"; conversationId: string; title: string; messages: { id: number; role: string; display_text: string }[] }
  | { type: "reset" };

export const initialChat: ChatState = {
  conversationId: null,
  title: "",
  items: [],
  status: "idle",
  confirm: null,
  background: null,
};

let seq = 0;
const nextId = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function closeStreaming(items: ChatItem[]): ChatItem[] {
  return items.map((it) => (it.kind === "assistant" && it.streaming ? { ...it, streaming: false } : it));
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "reset":
      return { ...initialChat, status: state.status, background: state.background };
    case "local_user":
      return { ...state, items: [...closeStreaming(state.items), { kind: "user", id: action.id, text: action.text }] };
    case "load":
      return {
        ...initialChat,
        status: state.status,
        background: state.background,
        conversationId: action.conversationId,
        title: action.title,
        items: action.messages.map((m) =>
          m.role === "user"
            ? { kind: "user", id: `m${m.id}`, text: m.display_text }
            : { kind: "assistant", id: `m${m.id}`, text: m.display_text, streaming: false },
        ),
      };
    case "event":
      return applyEvent(state, action.event, action.now ?? Date.now());
  }
}

function confirmFrom(ev: Extract<ServerEvent, { type: "confirm_request" }>, now: number): PendingConfirm {
  return {
    requestId: ev.request_id,
    tool: ev.tool,
    agent: ev.agent,
    description: ev.description,
    input: ev.input,
    risk: ev.risk,
    deadline: now + ev.timeout_s * 1000,
    routine: ev.background ? ev.routine : undefined,
  };
}

// Un turno de rutina: sólo cambia el estado, el indicador de rutina y las autorizaciones.
function applyBackground(state: ChatState, ev: ServerEvent, now: number): ChatState {
  const routine = "routine" in ev && ev.routine ? ev.routine : "rutina";
  switch (ev.type) {
    case "status":
      return { ...state, status: ev.state, background: ev.state === "idle" ? null : routine };
    case "confirm_request":
      return { ...state, background: routine, confirm: confirmFrom(ev, now) };
    case "confirm_closed":
      return state.confirm?.requestId === ev.request_id ? { ...state, confirm: null } : state;
    case "error":
      return state.confirm?.routine ? { ...state, confirm: null } : state;
    default:
      return state.background === routine ? state : { ...state, background: routine };
  }
}

function applyEvent(state: ChatState, ev: ServerEvent, now: number): ChatState {
  if ("background" in ev && ev.background) return applyBackground(state, ev, now);
  switch (ev.type) {
    case "routine_run":
      return { ...state, background: null };
    case "status":
      return { ...state, status: ev.state };
    case "conversation":
      return { ...state, conversationId: ev.conversation_id, title: ev.title };
    case "assistant_delta": {
      if (state.conversationId && ev.conversation_id !== state.conversationId) return state;
      const last = state.items[state.items.length - 1];
      if (last?.kind === "assistant" && last.streaming) {
        return { ...state, items: [...state.items.slice(0, -1), { ...last, text: last.text + ev.text }] };
      }
      return { ...state, items: [...state.items, { kind: "assistant", id: nextId("a"), text: ev.text, streaming: true }] };
    }
    case "tool_call":
      return {
        ...state,
        items: [
          ...closeStreaming(state.items),
          {
            kind: "tool",
            id: ev.call_id,
            tool: ev.tool,
            agent: ev.agent,
            input: ev.input,
            decision: ev.decision,
            reason: ev.reason,
            result: null,
          },
        ],
      };
    case "tool_result":
      return {
        ...state,
        items: state.items.map((it) =>
          it.kind === "tool" && it.id === ev.call_id
            ? { ...it, result: { ok: ev.ok, summary: ev.summary, preview: ev.preview, sources: ev.sources } }
            : it,
        ),
      };
    case "confirm_request":
      return { ...state, confirm: confirmFrom(ev, now) };
    case "confirm_closed":
      return state.confirm?.requestId === ev.request_id ? { ...state, confirm: null } : state;
    case "assistant_done": {
      const items = closeStreaming(state.items);
      if (ev.sources?.length) {
        // Las fuentes de la investigación se muestran bajo la última respuesta del turno.
        for (let i = items.length - 1; i >= 0; i--) {
          const it = items[i];
          if (it.kind === "user") break;
          if (it.kind === "assistant") {
            items[i] = { ...it, sources: ev.sources };
            break;
          }
        }
      }
      return { ...state, items };
    }
    case "error":
      return {
        ...state,
        confirm: ev.code === "busy" ? state.confirm : null,
        items: [
          ...closeStreaming(state.items),
          {
            kind: "notice",
            id: nextId("n"),
            level: ev.code === "cancelled" || ev.code === "busy" ? "info" : "error",
            text: ev.message,
          },
        ],
      };
    default:
      return state;
  }
}
