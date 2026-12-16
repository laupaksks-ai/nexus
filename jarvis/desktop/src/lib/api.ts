import type { RuntimeSettings, StatePayload } from "./protocol";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ConversationSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface VisibleMessage {
  id: number;
  role: "user" | "assistant";
  display_text: string;
  created_at: string;
}

export interface SystemSnapshot {
  os: string;
  os_version: string;
  machine: string;
  hostname: string;
  cpu: { percent: number; cores_logical: number; cores_physical: number | null };
  memory: { total_gb: number; used_gb: number; percent: number };
  disks: { mount: string; fstype: string; total_gb: number; used_gb: number; percent: number }[];
  battery: { percent: number; plugged: boolean | null; minutes_left: number | null } | null;
  uptime_hours: number;
  top_processes: { pid: number; name: string; memory_mb: number; cpu_percent: number }[];
}

export interface AuditEntry {
  id: number;
  created_at: string;
  conversation_id: string | null;
  event: string;
  tool: string | null;
  agent: string | null;
  input: unknown;
  decision: string | null;
  reason: string | null;
  ok: boolean | null;
  result_summary: string | null;
}

export interface UsageRow {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

export interface UsageSummary {
  days: number;
  total: UsageRow;
  by_model: (UsageRow & { model: string })[];
  by_day: (UsageRow & { day: string })[];
}

export interface SecretStatus {
  configured: boolean;
  source: "secure_store" | "environment" | null;
  secure_store: string | null;
}

export class Api {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new ApiError(0, "No hay conexión con el núcleo de JARVIS.");
    }
    if (!res.ok) {
      let detail = res.statusText;
      try {
        const data = await res.json();
        detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      } catch {
        /* sin cuerpo JSON */
      }
      throw new ApiError(res.status, detail);
    }
    return (await res.json()) as T;
  }

  state = () => this.request<StatePayload>("GET", "/api/state");
  settings = () => this.request<RuntimeSettings>("GET", "/api/settings");
  updateSettings = (patch: Partial<RuntimeSettings>) => this.request<RuntimeSettings>("PUT", "/api/settings", patch);
  models = () => this.request<{ models: { id: string; display_name: string }[] }>("GET", "/api/models");
  secretStatus = () => this.request<SecretStatus>("GET", "/api/secrets/anthropic");
  setSecret = (api_key: string) => this.request<SecretStatus>("PUT", "/api/secrets/anthropic", { api_key });
  deleteSecret = () => this.request<SecretStatus>("DELETE", "/api/secrets/anthropic");
  testSecret = () =>
    this.request<{ ok: boolean; code?: string; message?: string; model_available?: boolean; models?: number }>(
      "POST",
      "/api/secrets/anthropic/test",
    );
  conversations = () => this.request<{ conversations: ConversationSummary[] }>("GET", "/api/conversations");
  conversation = (id: string) =>
    this.request<ConversationSummary & { messages: VisibleMessage[] }>("GET", `/api/conversations/${id}`);
  deleteConversation = (id: string) => this.request<{ deleted: boolean }>("DELETE", `/api/conversations/${id}`);
  system = () => this.request<SystemSnapshot>("GET", "/api/system");
  audit = (limit = 100) => this.request<{ entries: AuditEntry[] }>("GET", `/api/audit?limit=${limit}`);
  usage = (days = 30) => this.request<UsageSummary>("GET", `/api/usage?days=${days}`);
}
