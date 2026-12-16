import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Gauge } from "../components/Gauge";
import type { AuditEntry, SystemSnapshot, UsageSummary } from "../lib/api";
import { useCore } from "../lib/core-context";
import { DECISION_LABEL, EVENT_LABEL, formatDate, formatTokens } from "../lib/labels";

type Tab = "metrics" | "audit" | "usage";

export function SystemView() {
  const { api } = useCore();
  const [tab, setTab] = useState<Tab>("metrics");
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">Diagnóstico</div>
          <h1>Sistema</h1>
        </div>
        <div className="tabs" role="tablist">
          {(
            [
              ["metrics", "Equipo"],
              ["audit", "Registro de acciones"],
              ["usage", "Consumo de API"],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} role="tab" type="button" aria-selected={tab === id} className={`tab${tab === id ? " active" : ""}`} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
      </header>
      {!api ? <div className="muted">Esperando al núcleo…</div> : tab === "metrics" ? <Metrics /> : tab === "audit" ? <Audit /> : <Usage />}
    </div>
  );
}

function Metrics() {
  const { api } = useCore();
  const [snap, setSnap] = useState<SystemSnapshot | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const s = await api!.system();
        if (alive) {
          setSnap(s);
          setError("");
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    };
    void tick();
    // Sólo se consulta mientras esta pestaña está visible.
    const id = setInterval(() => !document.hidden && void tick(), 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [api]);

  if (error) return <div className="notice notice-error">{error}</div>;
  if (!snap) return <div className="muted">Leyendo el equipo…</div>;
  return (
    <div className="system-grid">
      <div className="panel gauges">
        <Gauge value={snap.cpu.percent} label="CPU" detail={`${snap.cpu.cores_logical} núcleos lógicos`} />
        <Gauge value={snap.memory.percent} label="Memoria" detail={`${snap.memory.used_gb} / ${snap.memory.total_gb} GB`} />
        {snap.battery && (
          <Gauge
            value={snap.battery.percent}
            label="Batería"
            detail={snap.battery.plugged ? "Conectada" : snap.battery.minutes_left !== null ? `${snap.battery.minutes_left} min restantes` : "En batería"}
          />
        )}
      </div>
      <div className="panel">
        <h2 className="panel-title">Equipo</h2>
        <dl className="kv">
          <dt>Sistema</dt>
          <dd>{snap.os}</dd>
          <dt>Versión</dt>
          <dd className="mono">{snap.os_version}</dd>
          <dt>Nombre</dt>
          <dd>{snap.hostname}</dd>
          <dt>Arquitectura</dt>
          <dd>{snap.machine}</dd>
          <dt>Encendido</dt>
          <dd>{snap.uptime_hours} h</dd>
        </dl>
      </div>
      <div className="panel">
        <h2 className="panel-title">Discos</h2>
        {snap.disks.map((d) => (
          <div key={d.mount} className="bar-row">
            <div className="bar-label">
              <span className="mono">{d.mount}</span>
              <span>
                {d.used_gb} / {d.total_gb} GB
              </span>
            </div>
            <div className="bar">
              <div className={`bar-fill${d.percent > 90 ? " bad" : ""}`} style={{ width: `${d.percent}%` }} />
            </div>
          </div>
        ))}
      </div>
      <div className="panel wide">
        <h2 className="panel-title">Procesos con más memoria</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Proceso</th>
              <th>PID</th>
              <th className="num">Memoria</th>
            </tr>
          </thead>
          <tbody>
            {snap.top_processes.map((p) => (
              <tr key={p.pid}>
                <td>{p.name}</td>
                <td className="mono">{p.pid}</td>
                <td className="num mono">{p.memory_mb.toFixed(0)} MB</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Audit() {
  const { api } = useCore();
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setEntries((await api!.audit(200)).entries);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="panel">
      <div className="panel-bar">
        <h2 className="panel-title">Últimas acciones</h2>
        <button type="button" className="btn small ghost" onClick={() => void load()}>
          <RefreshCw size={14} /> Actualizar
        </button>
      </div>
      {error && <div className="notice notice-error">{error}</div>}
      {entries && entries.length === 0 && <div className="muted">Sin acciones registradas.</div>}
      {entries && entries.length > 0 && (
        <table className="table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Evento</th>
              <th>Herramienta</th>
              <th>Decisión</th>
              <th>Resultado</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id}>
                <td className="nowrap">{formatDate(e.created_at)}</td>
                <td>{EVENT_LABEL[e.event] ?? e.event}</td>
                <td className="mono">{e.tool ?? "—"}</td>
                <td>
                  {e.decision ? <span className={`pill pill-${e.decision}`}>{DECISION_LABEL[e.decision] ?? e.decision}</span> : "—"}
                </td>
                <td className="clip" title={e.result_summary ?? e.reason ?? ""}>
                  {e.result_summary ?? e.reason ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Usage() {
  const { api } = useCore();
  const [data, setData] = useState<UsageSummary | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api!
      .usage(30)
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [api]);
  if (error) return <div className="notice notice-error">{error}</div>;
  if (!data) return <div className="muted">Cargando…</div>;
  const t = data.total;
  const maxDay = Math.max(1, ...data.by_day.map((d) => d.input_tokens + d.output_tokens));
  return (
    <div className="system-grid">
      <div className="panel stats wide">
        {(
          [
            ["Peticiones", t.requests],
            ["Tokens de entrada", t.input_tokens],
            ["Tokens de salida", t.output_tokens],
            ["Leídos de caché", t.cache_read_input_tokens],
          ] as [string, number][]
        ).map(([k, v]) => (
          <div key={k} className="stat">
            <span className="stat-v">{formatTokens(v)}</span>
            <span className="stat-k">{k}</span>
          </div>
        ))}
        <p className="muted small">Últimos {data.days} días. Las cifras son los tokens que reportó la API de Claude.</p>
      </div>
      <div className="panel wide">
        <h2 className="panel-title">Por día (entrada + salida)</h2>
        {data.by_day.length === 0 ? (
          <div className="muted">Sin uso registrado.</div>
        ) : (
          <div className="day-bars">
            {data.by_day.map((d) => {
              const total = d.input_tokens + d.output_tokens;
              return (
                <div key={d.day} className="day-bar" title={`${d.day}: ${total} tokens`}>
                  <div className="day-fill" style={{ height: `${(total / maxDay) * 100}%` }} />
                  <span>{d.day.slice(5)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="panel wide">
        <h2 className="panel-title">Por modelo</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Modelo</th>
              <th className="num">Peticiones</th>
              <th className="num">Entrada</th>
              <th className="num">Salida</th>
            </tr>
          </thead>
          <tbody>
            {data.by_model.map((m) => (
              <tr key={m.model}>
                <td className="mono">{m.model}</td>
                <td className="num">{m.requests}</td>
                <td className="num mono">{formatTokens(m.input_tokens)}</td>
                <td className="num mono">{formatTokens(m.output_tokens)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
