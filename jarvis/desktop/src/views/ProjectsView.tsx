import { CheckSquare, FolderKanban, Plus, Square, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import type { Project, Task } from "../lib/api";
import { useCore } from "../lib/core-context";
import { formatDate, plural, PRIORITY_LABEL, PROJECT_STATUS_LABEL } from "../lib/labels";

function dueLabel(due: string | null): { text: string; tone: string } | null {
  if (!due) return null;
  const today = new Date();
  const ymd = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const day = due.slice(0, 10);
  const time = due.length > 10 ? ` ${due.slice(11, 16)}` : "";
  if (day < ymd) return { text: `Vencida · ${day}${time}`, tone: "bad" };
  if (day === ymd) return { text: `Hoy${time}`, tone: "warn" };
  return { text: `${day}${time}`, tone: "" };
}

export function ProjectsView() {
  const { api } = useCore();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [taskDraft, setTaskDraft] = useState({ title: "", due: "", priority: 2, project: "" });
  const [projectDraft, setProjectDraft] = useState<{ name: string; path: string; description: string } | null>(null);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const [p, t] = await Promise.all([api.projects(), api.tasks({ include_done: showDone, project: filter || undefined })]);
      setProjects(p.projects);
      setTasks(t.tasks);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api, showDone, filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addTask = (e: FormEvent) => {
    e.preventDefault();
    if (!api || !taskDraft.title.trim()) return;
    void run(() =>
      api.createTask({
        title: taskDraft.title.trim(),
        due: taskDraft.due || null,
        priority: taskDraft.priority as 1 | 2 | 3,
        project: taskDraft.project || filter || null,
      }),
    ).then((ok) => ok && setTaskDraft({ ...taskDraft, title: "", due: "", priority: 2 }));
  };

  const saveProject = (e: FormEvent) => {
    e.preventDefault();
    if (!api || !projectDraft?.name.trim()) return;
    void run(() =>
      api.saveProject({
        name: projectDraft.name.trim(),
        path: projectDraft.path.trim() || null,
        description: projectDraft.description.trim(),
      }),
    ).then((ok) => ok && setProjectDraft(null));
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Organización</div>
          <h1>Proyectos y tareas</h1>
        </div>
      </header>
      {error && <div className="notice notice-error">{error}</div>}

      <div className="projects-grid">
        <section className="panel">
          <div className="panel-bar">
            <h2 className="panel-title">Proyectos</h2>
            {!projectDraft && (
              <button type="button" className="btn small primary" onClick={() => setProjectDraft({ name: "", path: "", description: "" })}>
                <Plus size={14} /> Nuevo
              </button>
            )}
          </div>
          {projectDraft && (
            <form className="stack-form" onSubmit={saveProject}>
              <input
                value={projectDraft.name}
                onChange={(e) => setProjectDraft({ ...projectDraft, name: e.target.value })}
                placeholder="Nombre"
                maxLength={80}
                autoFocus
              />
              <input
                value={projectDraft.path}
                onChange={(e) => setProjectDraft({ ...projectDraft, path: e.target.value })}
                placeholder="Carpeta (opcional), p. ej. C:\Users\vos\Proyectos\tienda"
                maxLength={400}
              />
              <textarea
                value={projectDraft.description}
                onChange={(e) => setProjectDraft({ ...projectDraft, description: e.target.value })}
                placeholder="Descripción (opcional)"
                rows={2}
                maxLength={2000}
              />
              <div className="memory-form-actions">
                <button type="button" className="btn small ghost" onClick={() => setProjectDraft(null)}>
                  Cancelar
                </button>
                <button type="submit" className="btn small primary" disabled={busy || !projectDraft.name.trim()}>
                  Guardar
                </button>
              </div>
            </form>
          )}
          {projects === null ? (
            <div className="muted">Cargando…</div>
          ) : projects.length === 0 ? (
            <p className="muted small">Sin proyectos. Creá uno o pedíselo a JARVIS.</p>
          ) : (
            <ul className="project-list">
              <li>
                <button type="button" className={`project-row${filter === "" ? " current" : ""}`} onClick={() => setFilter("")}>
                  <span className="project-name">Todas las tareas</span>
                </button>
              </li>
              {projects.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={`project-row${filter === p.name ? " current" : ""}`}
                    onClick={() => setFilter(p.name)}
                  >
                    <span className="project-name">{p.name}</span>
                    <span className="project-meta">
                      {plural(p.open_tasks, "pendiente", "pendientes")} · {plural(p.memories, "recuerdo", "recuerdos")}
                    </span>
                    {p.path && <span className="project-path mono">{p.path}</span>}
                    {p.description && <span className="project-desc">{p.description}</span>}
                  </button>
                  <div className="project-actions">
                    <select
                      value={p.status}
                      aria-label={`Estado de ${p.name}`}
                      onChange={(e) =>
                        void run(() => api!.saveProject({ name: p.name, status: e.target.value as Project["status"] }))
                      }
                    >
                      {Object.entries(PROJECT_STATUS_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    {confirm === `p${p.id}` ? (
                      <>
                        <button
                          type="button"
                          className="btn small danger"
                          onClick={() =>
                            void run(() => api!.deleteProject(p.id)).then(() => {
                              setConfirm(null);
                              if (filter === p.name) setFilter("");
                            })
                          }
                        >
                          Eliminar
                        </button>
                        <button type="button" className="btn small ghost" onClick={() => setConfirm(null)}>
                          No
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn icon ghost"
                        aria-label={`Eliminar proyecto ${p.name}`}
                        title="Elimina el proyecto; sus tareas y recuerdos se conservan sin proyecto"
                        onClick={() => setConfirm(`p${p.id}`)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-bar">
            <h2 className="panel-title">{filter ? `Tareas · ${filter}` : "Tareas pendientes"}</h2>
            <label className="check">
              <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Mostrar completadas
            </label>
          </div>
          <form className="task-form" onSubmit={addTask}>
            <input
              value={taskDraft.title}
              onChange={(e) => setTaskDraft({ ...taskDraft, title: e.target.value })}
              placeholder="Nueva tarea"
              maxLength={200}
            />
            <input
              type="datetime-local"
              value={taskDraft.due}
              onChange={(e) => setTaskDraft({ ...taskDraft, due: e.target.value })}
              aria-label="Vencimiento"
            />
            <select
              value={taskDraft.priority}
              onChange={(e) => setTaskDraft({ ...taskDraft, priority: Number(e.target.value) })}
              aria-label="Prioridad"
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {PRIORITY_LABEL[n]}
                </option>
              ))}
            </select>
            {!filter && (
              <select
                value={taskDraft.project}
                onChange={(e) => setTaskDraft({ ...taskDraft, project: e.target.value })}
                aria-label="Proyecto"
              >
                <option value="">Sin proyecto</option>
                {(projects ?? []).map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <button type="submit" className="btn small primary" disabled={busy || !taskDraft.title.trim()}>
              <Plus size={14} /> Agregar
            </button>
          </form>
          {tasks === null ? (
            <div className="muted">Cargando…</div>
          ) : tasks.length === 0 ? (
            <div className="empty-page compact">
              <FolderKanban size={24} strokeWidth={1.3} />
              <p>No hay tareas {showDone ? "" : "pendientes"}.</p>
            </div>
          ) : (
            <ul className="task-list">
              {tasks.map((t) => {
                const due = dueLabel(t.done ? null : t.due);
                return (
                  <li key={t.id} className={`task-row${t.done ? " done" : ""}`}>
                    <button
                      type="button"
                      className="btn icon ghost"
                      aria-label={t.done ? "Marcar como pendiente" : "Marcar como completada"}
                      onClick={() => void run(() => api!.updateTask(t.id, { done: !t.done }))}
                    >
                      {t.done ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                    <div className="task-body">
                      <div className="task-title">{t.title}</div>
                      <div className="task-meta">
                        {t.priority === 1 && <span className="pill pill-denied">Alta</span>}
                        {due && <span className={`due due-${due.tone}`}>{due.text}</span>}
                        {t.project && !filter && <span className="pill pill-project">{t.project}</span>}
                        {t.done && t.completed_at && <span>Completada {formatDate(t.completed_at)}</span>}
                        {t.notes && <span className="task-notes">{t.notes}</span>}
                      </div>
                    </div>
                    {confirm === `t${t.id}` ? (
                      <div className="inline-confirm">
                        <button
                          type="button"
                          className="btn small danger"
                          onClick={() => void run(() => api!.deleteTask(t.id)).then(() => setConfirm(null))}
                        >
                          Eliminar
                        </button>
                        <button type="button" className="btn small ghost" onClick={() => setConfirm(null)}>
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn icon ghost"
                        aria-label="Eliminar tarea"
                        onClick={() => setConfirm(`t${t.id}`)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
