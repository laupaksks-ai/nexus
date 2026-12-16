import { History, MessageSquare, Pencil, Play, Plus, Square, Trash2, Workflow } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Toggle } from "../components/Toggle";
import type { Routine } from "../lib/api";
import { useCore } from "../lib/core-context";
import { formatDate } from "../lib/labels";
import type { RoutineRun } from "../lib/protocol";
import { DAY_SHORT, draftToSchedule, emptyDraft, type ScheduleDraft, scheduleToDraft } from "../lib/schedule";

const RUN_LABEL: Record<RoutineRun["status"], { text: string; cls: string }> = {
  running: { text: "En curso", cls: "pill-confirm" },
  done: { text: "Completada", cls: "pill-allowed" },
  error: { text: "Error", cls: "pill-denied" },
  cancelled: { text: "Detenida", cls: "" },
  refused: { text: "Rechazada", cls: "pill-denied" },
  skipped: { text: "Salteada", cls: "pill-confirm" },
};

interface Draft {
  id: number | null;
  name: string;
  prompt: string;
  notify: boolean;
  schedule: ScheduleDraft;
}

const newDraft = (): Draft => ({ id: null, name: "", prompt: "", notify: true, schedule: emptyDraft() });

export function AutomationsView({ onOpenConversation }: { onOpenConversation: (id: string) => void }) {
  const { api, chat, stop, routineTick, openConversation } = useCore();
  const [routines, setRoutines] = useState<Routine[] | null>(null);
  const [runs, setRuns] = useState<RoutineRun[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      const [r, h] = await Promise.all([api.routines(), api.routineRuns({ limit: 30 })]);
      setRoutines(r.routines);
      setRuns(h.runs);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load, routineTick]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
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

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!api || !draft) return;
    const schedule = draftToSchedule(draft.schedule);
    if (typeof schedule === "string") {
      setError(schedule);
      return;
    }
    const body = { name: draft.name.trim(), prompt: draft.prompt.trim(), notify: draft.notify, schedule };
    void run(() => (draft.id === null ? api.createRoutine(body) : api.updateRoutine(draft.id, body))).then(
      (ok) => ok && setDraft(null),
    );
  };

  const openRun = async (conversationId: string) => {
    await openConversation(conversationId);
    onOpenConversation(conversationId);
  };

  const s = draft?.schedule;
  const setSchedule = (patch: Partial<ScheduleDraft>) => draft && setDraft({ ...draft, schedule: { ...draft.schedule, ...patch } });
  const coreBusy = chat.status !== "idle";

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Productividad</div>
          <h1>Automatizaciones</h1>
        </div>
        {!draft && (
          <button type="button" className="btn small primary" onClick={() => setDraft(newDraft())}>
            <Plus size={14} /> Nueva rutina
          </button>
        )}
      </header>
      {error && <div className="notice notice-error">{error}</div>}
      {chat.background && (
        <div className="banner banner-routine">
          <Workflow size={15} />
          <span>
            Ejecutando la rutina «{chat.background}» en segundo plano.
          </span>
          <button type="button" className="btn small danger" onClick={stop}>
            <Square size={12} /> Detener
          </button>
        </div>
      )}

      {draft && s && (
        <section className="panel">
          <h2 className="panel-title">{draft.id === null ? "Nueva rutina" : `Editar «${draft.name}»`}</h2>
          <form className="stack-form" onSubmit={save}>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Nombre, p. ej. Resumen matutino"
              maxLength={80}
              autoFocus
            />
            <textarea
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
              placeholder="Qué debe hacer JARVIS, p. ej.: Dime las tareas de hoy y las vencidas, y el clima en Rosario."
              rows={3}
              maxLength={4000}
            />
            <div className="schedule-row">
              <select
                value={s.type}
                onChange={(e) => setSchedule({ type: e.target.value as ScheduleDraft["type"] })}
                aria-label="Frecuencia"
              >
                <option value="daily">Días de la semana</option>
                <option value="once">Una sola vez</option>
                <option value="monthly">Una vez al mes</option>
                <option value="interval">Cada cierto tiempo</option>
              </select>
              {s.type === "once" && (
                <input type="datetime-local" value={s.at} onChange={(e) => setSchedule({ at: e.target.value })} aria-label="Fecha y hora" />
              )}
              {s.type === "monthly" && (
                <label className="inline-field">
                  Día
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={s.day}
                    onChange={(e) => setSchedule({ day: Number(e.target.value) })}
                    aria-label="Día del mes"
                  />
                </label>
              )}
              {(s.type === "daily" || s.type === "monthly") && (
                <input type="time" value={s.time} onChange={(e) => setSchedule({ time: e.target.value })} aria-label="Hora" />
              )}
              {s.type === "interval" && (
                <>
                  <input
                    type="number"
                    min={1}
                    value={s.every}
                    onChange={(e) => setSchedule({ every: Number(e.target.value) })}
                    aria-label="Cada"
                  />
                  <select value={s.unit} onChange={(e) => setSchedule({ unit: e.target.value as ScheduleDraft["unit"] })} aria-label="Unidad">
                    <option value="minutes">minutos</option>
                    <option value="hours">horas</option>
                  </select>
                </>
              )}
            </div>
            {s.type === "daily" && (
              <div className="day-picker" role="group" aria-label="Días">
                {DAY_SHORT.map((label, i) => {
                  const on = s.days.includes(i);
                  return (
                    <button
                      key={label}
                      type="button"
                      className={`chip${on ? " chip-on" : ""}`}
                      aria-pressed={on}
                      onClick={() => setSchedule({ days: on ? s.days.filter((d) => d !== i) : [...s.days, i] })}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
            <label className="check">
              <input type="checkbox" checked={draft.notify} onChange={(e) => setDraft({ ...draft, notify: e.target.checked })} />
              Avisarme con una notificación de Windows al terminar
            </label>
            <p className="muted small">
              La rutina corre como si se la pidieras: respeta el nivel de autonomía y pide autorización para lo que la
              requiere. Si nadie responde, esa acción se cancela.
            </p>
            <div className="memory-form-actions">
              <button type="button" className="btn small ghost" onClick={() => setDraft(null)}>
                Cancelar
              </button>
              <button type="submit" className="btn small primary" disabled={busy || draft.name.trim().length < 2 || draft.prompt.trim().length < 5}>
                Guardar
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="panel">
        <h2 className="panel-title">Rutinas</h2>
        {routines === null ? (
          <div className="muted">Cargando…</div>
        ) : routines.length === 0 ? (
          <div className="empty-page compact">
            <Workflow size={24} strokeWidth={1.3} />
            <p>Sin rutinas. Crea una o pídele a JARVIS algo como «cada día a las 8 dime mis tareas».</p>
          </div>
        ) : (
          <ul className="task-list">
            {routines.map((r) => (
              <li key={r.id} className={`task-row routine-row${r.enabled ? "" : " done"}`}>
                <Toggle
                  checked={r.enabled}
                  label={r.enabled ? `Pausar ${r.name}` : `Activar ${r.name}`}
                  onChange={(v) => void run(() => api!.updateRoutine(r.id, { enabled: v }))}
                />
                <div className="task-body">
                  <div className="task-title">{r.name}</div>
                  <div className="task-meta">
                    <span>{r.schedule_text}</span>
                    {r.enabled && r.next_run_at && <span>Próxima: {formatDate(r.next_run_at)}</span>}
                    {!r.enabled && <span>En pausa</span>}
                    {r.last_run && (
                      <span className={`pill ${RUN_LABEL[r.last_run.status].cls}`}>
                        {RUN_LABEL[r.last_run.status].text} · {formatDate(r.last_run.started_at)}
                      </span>
                    )}
                  </div>
                  <div className="task-notes">{r.prompt}</div>
                </div>
                {confirm === r.id ? (
                  <div className="inline-confirm">
                    <button type="button" className="btn small danger" onClick={() => void run(() => api!.deleteRoutine(r.id)).then(() => setConfirm(null))}>
                      Eliminar
                    </button>
                    <button type="button" className="btn small ghost" onClick={() => setConfirm(null)}>
                      No
                    </button>
                  </div>
                ) : (
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn icon ghost"
                      aria-label={`Ejecutar ${r.name} ahora`}
                      title={coreBusy ? "JARVIS está ocupado" : "Ejecutar ahora"}
                      disabled={busy || coreBusy}
                      onClick={() => void run(() => api!.runRoutine(r.id))}
                    >
                      <Play size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn icon ghost"
                      aria-label={`Editar ${r.name}`}
                      onClick={() =>
                        setDraft({ id: r.id, name: r.name, prompt: r.prompt, notify: r.notify, schedule: scheduleToDraft(r.schedule) })
                      }
                    >
                      <Pencil size={14} />
                    </button>
                    <button type="button" className="btn icon ghost" aria-label={`Eliminar ${r.name}`} onClick={() => setConfirm(r.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel">
        <h2 className="panel-title">
          <History size={15} /> Historial
        </h2>
        {runs.length === 0 ? (
          <p className="muted small">Todavía no se ejecutó ninguna rutina.</p>
        ) : (
          <ul className="task-list">
            {runs.map((h) => (
              <li key={h.id} className="task-row">
                <span className={`pill ${RUN_LABEL[h.status].cls}`}>{RUN_LABEL[h.status].text}</span>
                <div className="task-body">
                  <div className="task-title">
                    {h.routine ?? "Rutina eliminada"}
                    <span className="muted small">
                      {" "}
                      · {h.trigger === "manual" ? "a pedido" : "programada"} · {formatDate(h.started_at)}
                    </span>
                  </div>
                  {h.summary && <div className="task-notes run-summary">{h.summary}</div>}
                </div>
                {h.conversation_id && (
                  <button
                    type="button"
                    className="btn icon ghost"
                    aria-label="Abrir la conversación de esta ejecución"
                    title="Abrir la conversación"
                    onClick={() => void openRun(h.conversation_id!)}
                  >
                    <MessageSquare size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
