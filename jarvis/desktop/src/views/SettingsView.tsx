import { CheckCircle2, KeyRound, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { SecretStatus } from "../lib/api";
import { bridge } from "../lib/bridge";
import { splitArgs } from "../lib/args";
import { useCore } from "../lib/core-context";
import { LEVEL_LABEL, RISK_LABEL } from "../lib/labels";
import type { RuntimeSettings } from "../lib/protocol";

const EFFORTS: { id: RuntimeSettings["effort"]; label: string }[] = [
  { id: "low", label: "Bajo — rápido y económico" },
  { id: "medium", label: "Medio — equilibrado" },
  { id: "high", label: "Alto — tareas complejas" },
  { id: "xhigh", label: "Muy alto" },
  { id: "max", label: "Máximo" },
];

type Feedback = { kind: "ok" | "error"; text: string } | null;

export function SettingsView() {
  const { api, state, refreshState, restartCore } = useCore();
  const [settings, setSettings] = useState<RuntimeSettings | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);

  const load = useCallback(async () => {
    if (!api) return;
    try {
      setSettings(await api.settings());
    } catch (e) {
      setFeedback({ kind: "error", text: (e as Error).message });
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!feedback) return;
    const id = setTimeout(() => setFeedback(null), 4000);
    return () => clearTimeout(id);
  }, [feedback]);

  const save = async (patch: Partial<RuntimeSettings>, okText = "Guardado") => {
    if (!api) return;
    try {
      setSettings(await api.updateSettings(patch));
      await refreshState();
      setFeedback({ kind: "ok", text: okText });
    } catch (e) {
      setFeedback({ kind: "error", text: (e as Error).message });
    }
  };

  if (!api || !settings || !state)
    return (
      <div className="page">
        <div className="muted">Esperando al núcleo…</div>
      </div>
    );

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <div className="eyebrow">Preferencias</div>
          <h1>Configuración</h1>
        </div>
        {feedback && <div className={`toast toast-${feedback.kind}`}>{feedback.text}</div>}
      </header>

      <ClaudeSection settings={settings} onSave={save} setFeedback={setFeedback} />

      <section className="panel">
        <h2 className="panel-title">
          <ShieldCheck size={16} /> Permisos y autonomía
        </h2>
        <div className="levels" role="radiogroup" aria-label="Nivel de autonomía">
          {[1, 2, 3].map((lvl) => (
            <button
              key={lvl}
              type="button"
              role="radio"
              aria-checked={settings.autonomy_level === lvl}
              className={`level-card${settings.autonomy_level === lvl ? " active" : ""}`}
              onClick={() => void save({ autonomy_level: lvl as 1 | 2 | 3 }, `Nivel ${lvl} activado`)}
            >
              <span className="level-num">{lvl}</span>
              <span className="level-name">{LEVEL_LABEL[lvl].name}</span>
              <span className="level-detail">{LEVEL_LABEL[lvl].detail}</span>
            </button>
          ))}
        </div>
        <p className="muted small">
          Eliminar archivos, enviar mensajes, compras y cambios críticos siempre requieren tu autorización, en cualquier nivel.
        </p>
        <h3 className="sub-title">Herramientas</h3>
        <table className="table">
          <thead>
            <tr>
              <th>Herramienta</th>
              <th>Agente</th>
              <th>Riesgo</th>
              <th>Sin confirmar (nivel 2)</th>
              <th>Pedir permiso siempre</th>
              <th>Bloquear</th>
            </tr>
          </thead>
          <tbody>
            {state.tools.map((t) => {
              const allowed = settings.allowlist.includes(t.name);
              const blocked = settings.blocklist.includes(t.name);
              return (
                <tr key={t.name}>
                  <td className="mono" title={t.description}>
                    {t.name}
                  </td>
                  <td>{t.agent}</td>
                  <td>
                    <span className={`risk-tag risk-${t.risk}`}>{RISK_LABEL[t.risk]}</span>
                  </td>
                  <td>
                    {t.risk === "action" ? (
                      <Toggle
                        checked={allowed}
                        label={`Permitir ${t.name} sin confirmar`}
                        onChange={(v) =>
                          void save({
                            allowlist: v ? [...settings.allowlist, t.name] : settings.allowlist.filter((n) => n !== t.name),
                          })
                        }
                      />
                    ) : (
                      <span className="muted small">{t.risk === "read" ? "No requiere" : "Siempre confirma"}</span>
                    )}
                  </td>
                  <td>
                    {t.risk === "sensitive" ? (
                      <span className="muted small">Siempre</span>
                    ) : (
                      <Toggle
                        checked={settings.confirmlist.includes(t.name)}
                        label={`Pedir permiso siempre para ${t.name}`}
                        onChange={(v) =>
                          void save({
                            confirmlist: v
                              ? [...settings.confirmlist, t.name]
                              : settings.confirmlist.filter((n) => n !== t.name),
                          })
                        }
                      />
                    )}
                  </td>
                  <td>
                    <Toggle
                      checked={blocked}
                      label={`Bloquear ${t.name}`}
                      onChange={(v) =>
                        void save({
                          blocklist: v ? [...settings.blocklist, t.name] : settings.blocklist.filter((n) => n !== t.name),
                        })
                      }
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2 className="panel-title">Agentes</h2>
        <div className="agents">
          {state.agents.map((a) => (
            <div key={a.id} className={`agent-row${a.available ? "" : " locked"}`}>
              <div>
                <div className="agent-name">{a.name}</div>
                <div className="muted small">{a.description}</div>
              </div>
              {a.available ? (
                <Toggle
                  checked={a.enabled}
                  label={`Activar agente ${a.name}`}
                  onChange={(v) => void save({ agents_enabled: { [a.id]: v } }, v ? `${a.name} activado` : `${a.name} desactivado`)}
                />
              ) : (
                <span className="nav-phase">Fase {a.phase}</span>
              )}
            </div>
          ))}
        </div>
      </section>

      <ComputerSection settings={settings} onSave={save} />
      <ProfileSection settings={settings} onSave={save} />
      <AppSection restartCore={restartCore} version={state.version} />
    </div>
  );
}

function ClaudeSection({
  settings,
  onSave,
  setFeedback,
}: {
  settings: RuntimeSettings;
  onSave: (p: Partial<RuntimeSettings>, ok?: string) => Promise<void>;
  setFeedback: (f: Feedback) => void;
}) {
  const { api, refreshState } = useCore();
  const [secret, setSecret] = useState<SecretStatus | null>(null);
  const [key, setKey] = useState("");
  const [models, setModels] = useState<{ id: string; display_name: string }[] | null>(null);
  const [model, setModel] = useState(settings.model);
  const [testing, setTesting] = useState(false);

  const loadSecret = useCallback(async () => {
    try {
      setSecret(await api!.secretStatus());
    } catch (e) {
      setFeedback({ kind: "error", text: (e as Error).message });
    }
  }, [api, setFeedback]);

  useEffect(() => {
    void loadSecret();
  }, [loadSecret]);

  useEffect(() => {
    if (!secret?.configured) return;
    api!
      .models()
      .then((r) => setModels(r.models))
      .catch(() => setModels(null));
  }, [api, secret?.configured]);

  const storeKey = async () => {
    try {
      setSecret(await api!.setSecret(key));
      setKey("");
      await refreshState();
      setFeedback({ kind: "ok", text: "Clave guardada en el almacén seguro" });
    } catch (e) {
      setFeedback({ kind: "error", text: (e as Error).message });
    }
  };

  const removeKey = async () => {
    try {
      setSecret(await api!.deleteSecret());
      await refreshState();
      setFeedback({ kind: "ok", text: "Clave eliminada" });
    } catch (e) {
      setFeedback({ kind: "error", text: (e as Error).message });
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const r = await api!.testSecret();
      setFeedback(
        r.ok
          ? {
              kind: r.model_available ? "ok" : "error",
              text: r.model_available ? "Conexión correcta con Claude" : `La clave funciona, pero ${settings.model} no está disponible`,
            }
          : { kind: "error", text: r.message ?? "Fallo de conexión" },
      );
    } finally {
      setTesting(false);
    }
  };

  const sourceText =
    secret?.source === "secure_store"
      ? `Guardada en ${secret.secure_store ?? "el almacén seguro"}`
      : secret?.source === "environment"
        ? "Tomada de la variable de entorno ANTHROPIC_API_KEY"
        : "Sin configurar";

  return (
    <section className="panel">
      <h2 className="panel-title">
        <KeyRound size={16} /> Claude
      </h2>
      <div className="field-row">
        <div className="field">
          <span className="field-label">Clave de API</span>
          <span className={`key-status${secret?.configured ? " ok" : ""}`}>
            {secret?.configured && <CheckCircle2 size={14} />} {sourceText}
          </span>
        </div>
        <div className="field-actions">
          {secret?.configured && (
            <button type="button" className="btn small ghost" onClick={() => void test()} disabled={testing}>
              {testing ? "Probando…" : "Probar conexión"}
            </button>
          )}
          {secret?.source === "secure_store" && (
            <button type="button" className="btn small ghost" onClick={() => void removeKey()}>
              <Trash2 size={14} /> Eliminar
            </button>
          )}
        </div>
      </div>
      {secret && !secret.secure_store ? (
        <p className="notice notice-error">
          Este sistema no ofrece un almacén de credenciales seguro. Define la variable de entorno ANTHROPIC_API_KEY.
        </p>
      ) : (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void storeKey();
          }}
        >
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={secret?.configured ? "Reemplazar clave (sk-ant-…)" : "Pega tu clave (sk-ant-…)"}
            aria-label="Clave de API de Claude"
          />
          <button type="submit" className="btn primary small" disabled={!key.trim()}>
            Guardar en almacén seguro
          </button>
        </form>
      )}

      <div className="grid-2">
        <label className="field">
          <span className="field-label">Modelo</span>
          {models ? (
            <select
              value={settings.model}
              onChange={(e) => void onSave({ model: e.target.value }, `Modelo: ${e.target.value}`)}
            >
              {!models.some((m) => m.id === settings.model) && <option value={settings.model}>{settings.model}</option>}
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name} ({m.id})
                </option>
              ))}
            </select>
          ) : (
            <div className="inline-form">
              <input value={model} onChange={(e) => setModel(e.target.value)} spellCheck={false} aria-label="Identificador del modelo" />
              <button
                type="button"
                className="btn small ghost"
                disabled={model === settings.model}
                onClick={() => void onSave({ model }, `Modelo: ${model}`)}
              >
                Aplicar
              </button>
            </div>
          )}
        </label>
        <label className="field">
          <span className="field-label">Esfuerzo de razonamiento</span>
          <select value={settings.effort} onChange={(e) => void onSave({ effort: e.target.value as RuntimeSettings["effort"] })}>
            {EFFORTS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

function ProfileSection({
  settings,
  onSave,
}: {
  settings: RuntimeSettings;
  onSave: (p: Partial<RuntimeSettings>, ok?: string) => Promise<void>;
}) {
  const [name, setName] = useState(settings.user_name);
  return (
    <section className="panel">
      <h2 className="panel-title">Perfil</h2>
      <div className="grid-2">
        <label className="field">
          <span className="field-label">¿Cómo debe llamarte JARVIS?</span>
          <div className="inline-form">
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            <button type="button" className="btn small ghost" disabled={name === settings.user_name} onClick={() => void onSave({ user_name: name.trim() })}>
              Guardar
            </button>
          </div>
        </label>
        <label className="field">
          <span className="field-label">Idioma preferido</span>
          <select value={settings.language} onChange={(e) => void onSave({ language: e.target.value as "es" | "en" })}>
            <option value="es">Español</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <div className="agents">
        <div className="agent-row">
          <div>
            <div className="agent-name">Recordar automáticamente</div>
            <div className="muted small">
              Antes de cada respuesta, JARVIS busca en su memoria los recuerdos relacionados con lo que le decís. Los de
              importancia 5 se usan siempre.
            </div>
          </div>
          <Toggle
            checked={settings.memory_auto_recall}
            label="Recordar automáticamente"
            onChange={(v) => void onSave({ memory_auto_recall: v }, v ? "Recuerdo automático activado" : "Recuerdo automático desactivado")}
          />
        </div>
      </div>
    </section>
  );
}

function AppSection({ restartCore, version }: { restartCore: (() => Promise<void>) | null; version: string }) {
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [toTray, setToTray] = useState<boolean | null>(null);
  useEffect(() => {
    if (!bridge) return;
    void bridge.getAutostart().then(setAutostart);
    void bridge.getCloseToTray().then(setToTray);
  }, []);

  return (
    <section className="panel">
      <h2 className="panel-title">Aplicación</h2>
      {bridge ? (
        <div className="agents">
          <div className="agent-row">
            <div>
              <div className="agent-name">Iniciar con Windows</div>
              <div className="muted small">Arranca minimizado en la bandeja del sistema.</div>
            </div>
            {autostart !== null && <Toggle checked={autostart} label="Iniciar con Windows" onChange={(v) => void bridge!.setAutostart(v).then(setAutostart)} />}
          </div>
          <div className="agent-row">
            <div>
              <div className="agent-name">Cerrar a la bandeja</div>
              <div className="muted small">Cerrar la ventana mantiene a JARVIS en segundo plano.</div>
            </div>
            {toTray !== null && <Toggle checked={toTray} label="Cerrar a la bandeja" onChange={(v) => void bridge!.setCloseToTray(v).then(setToTray)} />}
          </div>
        </div>
      ) : (
        <p className="muted small">Las opciones de inicio y bandeja están disponibles en la aplicación de escritorio.</p>
      )}
      <div className="field-row">
        <span className="muted small">Núcleo v{version}</span>
        {restartCore && (
          <button type="button" className="btn small ghost" onClick={() => void restartCore()}>
            <RotateCcw size={14} /> Reiniciar núcleo
          </button>
        )}
      </div>
    </section>
  );
}

function ComputerSection({
  settings,
  onSave,
}: {
  settings: RuntimeSettings;
  onSave: (p: Partial<RuntimeSettings>, ok?: string) => Promise<void>;
}) {
  const [root, setRoot] = useState("");
  const [alias, setAlias] = useState({ name: "", target: "" });
  const [cmd, setCmd] = useState({ name: "", line: "", description: "", safe: false });
  const cmdName = cmd.name.trim().toLowerCase().replace(/\s+/g, "_");

  return (
    <section className="panel">
      <h2 className="panel-title">Equipo: carpetas, aplicaciones y comandos</h2>

      <h3 className="sub-title">Carpetas permitidas</h3>
      <p className="muted small">
        JARVIS sólo lee y modifica archivos dentro de estas carpetas. Vacío = tu carpeta de usuario (sin AppData). Las
        carpetas de credenciales, llaves y navegadores están prohibidas siempre.
      </p>
      <ul className="chip-list">
        {settings.allowed_roots.length === 0 && <li className="muted small">Carpeta de usuario (predeterminado)</li>}
        {settings.allowed_roots.map((r) => (
          <li key={r} className="chip-item mono">
            {r}
            <button
              type="button"
              className="btn icon ghost"
              aria-label={`Quitar ${r}`}
              onClick={() => void onSave({ allowed_roots: settings.allowed_roots.filter((x) => x !== r) }, "Carpeta quitada")}
            >
              <Trash2 size={13} />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!root.trim()) return;
          void onSave({ allowed_roots: [...settings.allowed_roots, root.trim()] }, "Carpeta agregada").then(() => setRoot(""));
        }}
      >
        <input value={root} onChange={(e) => setRoot(e.target.value)} placeholder="C:\Users\vos\Proyectos o D:\Trabajo" maxLength={399} />
        <button type="submit" className="btn small ghost" disabled={!root.trim()}>
          Agregar
        </button>
      </form>

      <h3 className="sub-title">Alias de aplicaciones</h3>
      <p className="muted small">
        JARVIS encuentra solo las apps del menú Inicio. Usá alias para programas portables o nombres propios («el sistema
        de facturación»).
      </p>
      {Object.keys(settings.apps).length > 0 && (
        <table className="table">
          <tbody>
            {Object.entries(settings.apps).map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td className="mono clip">{v}</td>
                <td className="num">
                  <button
                    type="button"
                    className="btn icon ghost"
                    aria-label={`Quitar alias ${k}`}
                    onClick={() => {
                      const next = { ...settings.apps };
                      delete next[k];
                      void onSave({ apps: next }, "Alias quitado");
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!alias.name.trim() || !alias.target.trim()) return;
          void onSave({ apps: { ...settings.apps, [alias.name.trim()]: alias.target.trim() } }, "Alias guardado").then(() =>
            setAlias({ name: "", target: "" }),
          );
        }}
      >
        <input value={alias.name} onChange={(e) => setAlias({ ...alias, name: e.target.value })} placeholder="Nombre" maxLength={60} />
        <input
          value={alias.target}
          onChange={(e) => setAlias({ ...alias, target: e.target.value })}
          placeholder="Ruta del programa, archivo o URL"
          maxLength={399}
        />
        <button type="submit" className="btn small ghost" disabled={!alias.name.trim() || !alias.target.trim()}>
          Agregar
        </button>
      </form>

      <h3 className="sub-title">Visión</h3>
      <p className="muted small">
        Las capturas se toman sólo cuando hacen falta, se muestran en la conversación y piden permiso mientras
        «capture_screen» y «capture_window» tengan activado «Pedir permiso siempre» (arriba).
      </p>
      <label className="field">
        <span className="field-label">Resolución enviada a Claude</span>
        <select
          value={settings.vision.max_width}
          onChange={(e) => void onSave({ vision: { max_width: Number(e.target.value) } }, "Resolución guardada")}
        >
          <option value={1024}>1024 px — más rápido y económico</option>
          <option value={1568}>1568 px — recomendado</option>
          <option value={2048}>2048 px — más detalle (texto pequeño)</option>
        </select>
      </label>

      <h3 className="sub-title">Comandos autorizados</h3>
      <p className="muted small">
        JARVIS sólo ejecuta estos comandos, por nombre y sin consola intermedia. Los no marcados como seguros, y los que
        contengan palabras como del, rm, format o shutdown, piden autorización siempre.
      </p>
      {settings.commands.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Comando</th>
              <th>Seguro</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {settings.commands.map((c) => (
              <tr key={c.name}>
                <td className="mono" title={c.description}>
                  {c.name}
                </td>
                <td className="mono clip">{c.argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}</td>
                <td>
                  <Toggle
                    checked={c.safe}
                    label={`Marcar ${c.name} como seguro`}
                    onChange={(v) =>
                      void onSave({ commands: settings.commands.map((x) => (x.name === c.name ? { ...x, safe: v } : x)) })
                    }
                  />
                </td>
                <td className="num">
                  <button
                    type="button"
                    className="btn icon ghost"
                    aria-label={`Quitar comando ${c.name}`}
                    onClick={() => void onSave({ commands: settings.commands.filter((x) => x.name !== c.name) }, "Comando quitado")}
                  >
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form
        className="command-form"
        onSubmit={(e) => {
          e.preventDefault();
          const argv = splitArgs(cmd.line);
          if (!cmdName || argv.length === 0) return;
          void onSave(
            {
              commands: [
                ...settings.commands.filter((x) => x.name !== cmdName),
                { name: cmdName, argv, safe: cmd.safe, description: cmd.description.trim() },
              ],
            },
            "Comando guardado",
          ).then(() => setCmd({ name: "", line: "", description: "", safe: false }));
        }}
      >
        <input value={cmd.name} onChange={(e) => setCmd({ ...cmd, name: e.target.value })} placeholder="nombre_corto" maxLength={64} />
        <input
          value={cmd.line}
          onChange={(e) => setCmd({ ...cmd, line: e.target.value })}
          placeholder='git -C "C:\Proyectos\tienda" pull'
          maxLength={1000}
        />
        <input
          value={cmd.description}
          onChange={(e) => setCmd({ ...cmd, description: e.target.value })}
          placeholder="Para qué sirve"
          maxLength={200}
        />
        <label className="check">
          <input type="checkbox" checked={cmd.safe} onChange={(e) => setCmd({ ...cmd, safe: e.target.checked })} /> Seguro
        </label>
        <button type="submit" className="btn small ghost" disabled={!/^[a-z0-9_]{1,64}$/.test(cmdName) || !cmd.line.trim()}>
          Agregar
        </button>
      </form>
    </section>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`toggle${checked ? " on" : ""}`} onClick={() => onChange(!checked)}>
      <span className="toggle-knob" />
    </button>
  );
}
