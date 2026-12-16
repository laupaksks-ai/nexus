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

export interface Client {
  id: number;
  name: string;
  phone: string;
  email: string;
  notes: string;
  income_cents: number;
  repairs: number;
}

export interface Product {
  id: number;
  name: string;
  sku: string;
  stock: number;
  min_stock: number;
  cost_cents: number | null;
  price_cents: number | null;
  low: boolean;
}

export type RepairStatus = "received" | "in_progress" | "ready" | "delivered" | "cancelled";

export interface Repair {
  id: number;
  client_id: number | null;
  client: string | null;
  client_phone: string | null;
  device: string;
  issue: string;
  price_cents: number;
  status: RepairStatus;
  notes: string;
  received_at: string;
  delivered_at: string | null;
}

export interface Transaction {
  id: number;
  kind: "income" | "expense";
  amount_cents: number;
  currency: string;
  category: string;
  description: string;
  client_id: number | null;
  client: string | null;
  repair_id: number | null;
  occurred_on: string;
}

export interface TransactionInput {
  kind: "income" | "expense";
  amount: string;
  description: string;
  category?: string;
  client?: number | null;
  repair_id?: number | null;
  date?: string;
}

export interface BusinessSummary {
  from: string;
  to: string;
  currency: string;
  income_cents: number;
  expense_cents: number;
  balance_cents: number;
  transactions: number;
  by_category: { kind: "income" | "expense"; category: string; total_cents: number; n: number }[];
  top_clients: { name: string; total_cents: number }[];
  repairs_open: Record<"received" | "in_progress" | "ready", number>;
  repairs_delivered: number;
  low_stock: { name: string; stock: number; min_stock: number }[];
}

export type RoutineInput = Partial<Pick<Routine, "name" | "prompt" | "schedule" | "enabled" | "notify">>;

const qs = (params: Record<string, string | number | boolean | null | undefined>) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "");
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : "";
};

export interface VoiceStatus {
  available: boolean;
  error: string | null;
  loaded: string | null;
  downloaded: string[];
  model: string;
  mode: string;
}

export class Api {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    const raw = body instanceof ArrayBuffer;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(body !== undefined ? { "Content-Type": raw ? "application/octet-stream" : "application/json" } : {}),
        },
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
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
  voiceStatus = () => this.request<VoiceStatus>("GET", "/api/voice/status");
  /** Audio PCM16 mono → texto. El núcleo no guarda el audio ni la transcripción. */
  transcribe = (pcm: ArrayBuffer, rate: number) =>
    this.request<{ text: string; model: string; duration_s: number; elapsed_s: number }>(
      "POST",
      `/api/voice/transcribe?rate=${rate}`,
      pcm,
    );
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
  businessSummary = (period: string) => this.request<BusinessSummary>("GET", `/api/business/summary${qs({ period })}`);
  transactions = (opts: { from?: string; to?: string; kind?: string } = {}) =>
    this.request<{ transactions: Transaction[] }>("GET", `/api/business/transactions${qs(opts)}`);
  previewTransaction = (body: TransactionInput) =>
    this.request<{ text: string }>("POST", "/api/business/transactions/preview", body);
  createTransaction = (body: TransactionInput) => this.request<Transaction>("POST", "/api/business/transactions", body);
  deleteTransaction = (id: number) => this.request<{ deleted: boolean }>("DELETE", `/api/business/transactions/${id}`);
  clients = (q = "") => this.request<{ clients: Client[] }>("GET", `/api/business/clients${qs({ q })}`);
  saveClient = (body: Partial<Pick<Client, "id" | "name" | "phone" | "email" | "notes">>) =>
    this.request<Client>("POST", "/api/business/clients", body);
  deleteClient = (id: number) => this.request<{ deleted: boolean }>("DELETE", `/api/business/clients/${id}`);
  products = () => this.request<{ products: Product[] }>("GET", "/api/business/products");
  saveProduct = (body: { name: string; sku?: string; min_stock?: number; stock?: number; price?: string; cost?: string }) =>
    this.request<Product>("POST", "/api/business/products", body);
  adjustStock = (id: number, delta: number, reason: string) =>
    this.request<Product>("POST", `/api/business/products/${id}/stock`, { delta, reason });
  repairs = (openOnly: boolean) => this.request<{ repairs: Repair[] }>("GET", `/api/business/repairs${qs({ open_only: openOnly })}`);
  createRepair = (body: { device: string; issue: string; client?: number | null; price?: string }) =>
    this.request<Repair>("POST", "/api/business/repairs", body);
  updateRepair = (id: number, body: { status?: RepairStatus; price?: string; notes?: string }) =>
    this.request<Repair>("PUT", `/api/business/repairs/${id}`, body);

  routineRuns = (opts: { routine_id?: number; limit?: number } = {}) =>
    this.request<{ runs: RoutineRun[] }>("GET", `/api/routines/runs${qs(opts)}`);
}
