// Tipos del protocolo v1 (ver docs/PROTOCOL.md).

export type CoreState = "idle" | "thinking" | "acting" | "waiting_confirmation";
export type Decision = "allowed" | "confirm" | "denied" | "blocked";

export interface AgentInfo {
  id: string;
  name: string;
  description: string;
  phase: number;
  available: boolean;
  enabled: boolean;
}

export interface ToolInfo {
  name: string;
  agent: string;
  risk: "read" | "action" | "sensitive" | "forbidden";
  description: string;
}

export interface StatePayload {
  version: string;
  llm: { provider: string; model: string; configured: boolean; source: string | null; secure_store: string | null };
  autonomy_level: 1 | 2 | 3;
  busy: boolean;
  status: CoreState;
  agents: AgentInfo[];
  tools: ToolInfo[];
}

export interface VoiceSettings {
  mode: "off" | "push" | "wake" | "continuous";
  sensitivity: number;
  wake_word: string;
  stt_model: "tiny" | "base" | "small" | "medium";
  tts_enabled: boolean;
  tts_voice: string;
  tts_rate: number;
  tts_volume: number;
  speak_replies: "voice" | "always" | "never";
  barge_in: boolean;
}

export interface AuthorizedCommand {
  name: string;
  argv: string[];
  safe: boolean;
  description: string;
}

export interface RuntimeSettings {
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  autonomy_level: 1 | 2 | 3;
  agents_enabled: Record<string, boolean>;
  allowlist: string[];
  blocklist: string[];
  confirmlist: string[];
  allowed_roots: string[];
  apps: Record<string, string>;
  commands: AuthorizedCommand[];
  memory_auto_recall: boolean;
  user_name: string;
  language: "es" | "en";
  voice: VoiceSettings;
  vision: { max_width: number };
  business: { currency: string; low_stock_alerts: boolean };
}

export interface Source {
  url: string;
  title: string;
}

export type ServerEvent =
  | { type: "hello"; protocol: number; state: StatePayload }
  | { type: "status"; state: CoreState }
  | { type: "conversation"; conversation_id: string; title: string }
  | { type: "assistant_delta"; conversation_id: string; text: string }
  | {
      type: "tool_call";
      call_id: string;
      tool: string;
      agent: string | null;
      input: unknown;
      decision: Decision;
      reason: string;
    }
  | { type: "tool_result"; call_id: string; ok: boolean; summary: string; preview?: string; sources?: Source[] }
  | {
      type: "confirm_request";
      request_id: string;
      tool: string;
      agent: string;
      description: string;
      input: unknown;
      risk: "action" | "sensitive";
      timeout_s: number;
    }
  | { type: "confirm_closed"; request_id: string }
  | {
      type: "assistant_done";
      conversation_id: string;
      stop_reason: string | null;
      usage: Record<string, number>;
      sources?: Source[];
    }
  | { type: "error"; code: string; message: string }
  | { type: "pong" };

export type ClientMessage =
  | { type: "user_message"; conversation_id: string | null; text: string }
  | { type: "confirm_response"; request_id: string; approved: boolean }
  | { type: "stop" }
  | { type: "ping" };
