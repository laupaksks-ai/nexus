import type { RoutineRun, RunningRoutine, RuntimeSettings, StatePayload } from "./protocol";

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

export type MemoryCategory = "personal" | "preference" | "project" | "business" | "conversation" | "temporary";

export interface Memory {
  id: number;
  category: MemoryCategory;
  content: string;
  tags: string[];
  importance: number;
  source: string;
  project_id: number | null;
  project: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
  score?: number;
  semantic?: number | null;
}

export interface MemoryStatus {
  memories: number;
  embedded: number;
  semantic: boolean;
  semantic_model: string | null;
  semantic_error: string | null;
}

export interface MemoryListing {
  memories: Memory[];
  counts: Partial<Record<MemoryCategory, number>>;
  categories: Record<MemoryCategory, string>;
  status: MemoryStatus;
}

export interface Project {
  id: number;
  name: string;
  path: string | null;
  description: string;
  status: "active" | "paused" | "done";
  open_tasks: number;
  memories: number;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: number;
  title: string;
  notes: string;
  due: string | null;
  priority: 1 | 2 | 3;
  done: boolean;
  project_id: number | null;
  project: string | null;
  created_at: string;
  completed_at: string | null;
}

export type MemoryInput = Partial<Pick<Memory, "content" | "category" | "tags" | "importance">> & {
  project?: string | null;
  expires_in_days?: number;
};

export type TaskInput = Partial<Pick<Task, "title" | "notes" | "due" | "priority" | "done">> & {
  project?: string | null;
};

export type Schedule =
  | { type: "once"; at: string }
  | { type: "daily"; time: string; days: number[] }
  | { type: "monthly"; day: number; time: string }
  | { type: "interval"; minutes: number };

export interface Routine {
  id: number;
  name: string;
  prompt: string;
  schedule: Schedule;
  schedule_text: string;
  enabled: boolean;
  notify: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_run: Omit<RoutineRun, "routine_id" | "routine"> | null;
}

export type RoutineInput = Partial<Pick<Routine, "name" | "prompt" | "schedule" | "enabled" | "notify">>;

const qs = (params: Record<string, string | number | boolean | null | undefined>) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : "";
};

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

  memories = (opts: { category?: string; q?: string } = {}) =>
    this.request<MemoryListing>("GET", `/api/memory${qs(opts)}`);
  createMemory = (body: MemoryInput) => this.request<Memory>("POST", "/api/memory", body);
  updateMemory = (id: number, body: MemoryInput) => this.request<Memory>("PUT", `/api/memory/${id}`, body);
  deleteMemory = (id: number) => this.request<{ deleted: boolean }>("DELETE", `/api/memory/${id}`);

  projects = () => this.request<{ projects: Project[] }>("GET", "/api/projects");
  saveProject = (body: Partial<Pick<Project, "name" | "path" | "description" | "status">>) =>
    this.request<Project>("POST", "/api/projects", body);
  deleteProject = (id: number) => this.request<{ deleted: boolean }>("DELETE", `/api/projects/${id}`);

  tasks = (opts: { include_done?: boolean; project?: string } = {}) =>
    this.request<{ tasks: Task[] }>("GET", `/api/tasks${qs(opts)}`);
  createTask = (body: TaskInput) => this.request<Task>("POST", "/api/tasks", body);
  updateTask = (id: number, body: TaskInput) => this.request<Task>("PUT", `/api/tasks/${id}`, body);
  deleteTask = (id: number) => this.request<{ deleted: boolean }>("DELETE", `/api/tasks/${id}`);

  routines = () => this.request<{ routines: Routine[]; running: RunningRoutine | null }>("GET", "/api/routines");
  createRoutine = (body: RoutineInput) => this.request<Routine>("POST", "/api/routines", body);
  updateRoutine = (id: number, body: RoutineInput) => this.request<Routine>("PUT", `/api/routines/${id}`, body);
  deleteRoutine = (id: number) => this.request<{ deleted: boolean }>("DELETE", `/api/routines/${id}`);
  runRoutine = (id: number) =>
    this.request<{ started: boolean; running: RunningRoutine | null }>("POST", `/api/routines/${id}/run`);
  routineRuns = (opts: { routine_id?: number; limit?: number } = {}) =>
    this.request<{ runs: RoutineRun[] }>("GET", `/api/routines/runs${qs(opts)}`);
}
