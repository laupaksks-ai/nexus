import { Brain, Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Memory, MemoryCategory, MemoryListing } from "../lib/api";
import { useCore } from "../lib/core-context";
import { formatDate, IMPORTANCE_LABEL, plural } from "../lib/labels";

const CATEGORY_ORDER: MemoryCategory[] = ["personal", "preference", "project", "business", "conversation", "temporary"];

interface Draft {
  content: string;
  category: MemoryCategory;
  importance: number;
  tags: string;
  project: string;
}

const emptyDraft = (category: MemoryCategory = "personal"): Draft => ({
  content: "",
  category,
  importance: 3,
  tags: "",
  project: "",
});

const toDraft = (m: Memory): Draft => ({
  content: m.content,
  category: m.category,
  importance: m.importance,
  tags: m.tags.join(", "),
  project: m.project ?? "",
});

const splitTags = (s: string) =>
  s
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

function MemoryForm({
  draft,
  categories,
  onChange,
  onSubmit,
  onCancel,
  submitLabel,
  busy,
}: {
  draft: Draft;
  categories: Record<string, string>;
  onChange: (d: Draft) => void;
  onSubmit: () => void;
  onCancel: () => void;
  submitLabel: string;
  busy: boolean;
}) {
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };
  return (
    <form className="memory-form" onSubmit={submit}>
      <textarea
        value={draft.content}
        onChange={(e) => onChange({ ...draft, content: e.target.value })}
        placeholder="Un dato en una frase, p. ej.: «Prefiere las reuniones por la mañana»"
        maxLength={2000}
        rows={2}
        autoFocus
      />
      <div className="memory-form-row">
        <label className="field">
          <span className="field-label">Categoría</span>
          <select value={draft.category} onChange={(e) => onChange({ ...draft, category: e.target.value as MemoryCategory })}>
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {categories[c] ?? c}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Importancia</span>
          <select value={draft.importance} onChange={(e) => onChange({ ...draft, importance: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} · {IMPORTANCE_LABEL[n]}
              </option>
            ))}
          </select>
        </label>
        <label className="field grow">
          <span className="field-label">Etiquetas (separadas por coma)</span>
          <input value={draft.tags} onChange={(e) => onChange({ ...draft, tags: e.target.value })} maxLength={300} />
        </label>
        <label className="field">
          <span className="field-label">Proyecto</span>
          <input value={draft.project} onChange={(e) => onChange({ ...draft, project: e.target.value })} maxLength={80} />
        </label>
      </div>
      <div className="memory-form-actions">
        <span className="muted small">
          Importancia 5: JARVIS lo tiene presente en todas las conversaciones. No se guardan contraseñas ni claves.
        </span>
        <button type="button" className="btn small ghost" onClick={onCancel}>
          <X size={14} /> Cancelar
        </button>
        <button type="submit" className="btn small primary" disabled={busy || !draft.content.trim()}>
          <Check size={14} /> {submitLabel}
        </button>
      </div>
    </form>
  );
}

export function MemoryView() {
  const { api } = useCore();
  const [data, setData] = useState<MemoryListing | null>(null);
  const [category, setCategory] = useState<MemoryCategory | "">("");
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<{ id: number; draft: Draft } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      setData(await api.memories({ category: category || undefined, q: appliedQuery || undefined }));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, category, appliedQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setError("");
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const payload = (d: Draft) => ({
    content: d.content.trim(),
    category: d.category,
    importance: d.importance,
    tags: splitTags(d.tags),
    project: d.project.trim() || null,
  });

  const categories = data?.categories ?? ({} as Record<string, string>);
  const total = Object.values(data?.counts ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  const status = data?.status;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Memoria permanente</div>
          <h1>Memoria</h1>
        </div>
        <form
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(query.trim());
          }}
        >
          <Search size={15} />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!e.target.value) setAppliedQuery("");
            }}
            placeholder="Buscar por texto o significado (Enter)"
          />
        </form>
      </header>

      {status && (
        <div className="memory-status muted small">
          {plural(status.memories, "recuerdo", "recuerdos")} ·{" "}
          {status.semantic
            ? `búsqueda híbrida (texto + significado), ${status.embedded} indexados`
            : `búsqueda sólo por texto${status.semantic_error ? ` — ${status.semantic_error}` : ""}`}
        </div>
      )}

      <div className="tabs">
        <button type="button" className={`tab${category === "" ? " active" : ""}`} onClick={() => setCategory("")}>
          Todas <span className="tab-count">{total}</span>
        </button>
        {CATEGORY_ORDER.map((c) => (
          <button key={c} type="button" className={`tab${category === c ? " active" : ""}`} onClick={() => setCategory(c)}>
            {categories[c] ?? c} <span className="tab-count">{data?.counts[c] ?? 0}</span>
          </button>
        ))}
        <span className="tabs-spacer" />
        {!creating && (
          <button type="button" className="btn small primary" onClick={() => setCreating(emptyDraft(category || "personal"))}>
            <Plus size={14} /> Agregar
          </button>
        )}
      </div>

      {error && <div className="notice notice-error">{error}</div>}

      {creating && (
        <div className="panel">
          <MemoryForm
            draft={creating}
            categories={categories}
            onChange={setCreating}
            onCancel={() => setCreating(null)}
            busy={busy}
            submitLabel="Guardar"
            onSubmit={() =>
              void run(() => api!.createMemory(payload(creating))).then((ok) => ok && setCreating(null))
            }
          />
        </div>
      )}

      {data === null ? (
        <div className="muted">Cargando…</div>
      ) : data.memories.length === 0 ? (
        <div className="empty-page">
          <Brain size={28} strokeWidth={1.3} />
          <p>
            {appliedQuery
              ? "Ningún recuerdo coincide con la búsqueda."
              : "Todavía no hay recuerdos. Contale algo a JARVIS («acordate de que…») o agregalo acá."}
          </p>
        </div>
      ) : (
        <ul className="memory-list">
          {data.memories.map((m) =>
            editing?.id === m.id ? (
              <li key={m.id} className="memory-row editing">
                <MemoryForm
                  draft={editing.draft}
                  categories={categories}
                  onChange={(d) => setEditing({ id: m.id, draft: d })}
                  onCancel={() => setEditing(null)}
                  busy={busy}
                  submitLabel="Guardar cambios"
                  onSubmit={() =>
                    void run(() => api!.updateMemory(m.id, payload(editing.draft))).then((ok) => ok && setEditing(null))
                  }
                />
              </li>
            ) : (
              <li key={m.id} className="memory-row">
                <div className={`importance imp-${m.importance}`} title={`Importancia ${IMPORTANCE_LABEL[m.importance]}`}>
                  {m.importance}
                </div>
                <div className="memory-body">
                  <div className="memory-content">{m.content}</div>
                  <div className="memory-meta">
                    <span className="pill">{categories[m.category] ?? m.category}</span>
                    {m.project && <span className="pill pill-project">{m.project}</span>}
                    {m.tags.map((t) => (
                      <span key={t} className="tag">
                        #{t}
                      </span>
                    ))}
                    <span>
                      {m.source === "assistant" ? "Guardado por JARVIS" : "Guardado por vos"} · {formatDate(m.updated_at)}
                    </span>
                    {m.expires_at && <span>· vence {formatDate(m.expires_at)}</span>}
                    {appliedQuery && m.semantic != null && <span>· similitud {Math.round(m.semantic * 100)}%</span>}
                  </div>
                </div>
                {confirmDelete === m.id ? (
                  <div className="inline-confirm">
                    <span>¿Olvidar?</span>
                    <button
                      type="button"
                      className="btn small danger"
                      disabled={busy}
                      onClick={() => void run(() => api!.deleteMemory(m.id)).then(() => setConfirmDelete(null))}
                    >
                      Olvidar
                    </button>
                    <button type="button" className="btn small ghost" onClick={() => setConfirmDelete(null)}>
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn icon ghost"
                      aria-label="Editar recuerdo"
                      onClick={() => setEditing({ id: m.id, draft: toDraft(m) })}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn icon ghost"
                      aria-label="Olvidar recuerdo"
                      onClick={() => setConfirmDelete(m.id)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}
