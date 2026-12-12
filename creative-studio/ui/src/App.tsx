import "../../src/fonts";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Player, PlayerRef } from "@remotion/player";
import { Film } from "../../src/engine/Film";
import { FORMATS } from "../../src/formats";
import { resolveForPreview } from "../../src/sample";
import { STYLES } from "../../src/styles/presets";
import type { CameraShot, FormatId, ProjectSpec, SceneKind, SceneSpec, StyleId, TransitionId } from "../../src/types";
import { api, JobEvent, ProjectData, ProjectSummary } from "./api";

const FORMAT_LABEL: Record<FormatId, string> = { "9x16": "9:16 · Vertical", "16x9": "16:9 · Horizontal", "1x1": "1:1 · Cuadrado" };
const KINDS: SceneKind[] = ["hook", "reveal", "feature", "macro", "energy", "title", "media", "endcard"];
const CAMERAS: CameraShot[] = ["silhouette-rise", "orbit-reveal", "screen-push", "macro-lens", "spin-energy", "hero-front", "hero-back", "none"];
const TRANSITIONS: TransitionId[] = ["flash", "glitch", "light-leak", "whip", "wipe", "fade", "cut"];
const VOICES = ["em_alex", "em_santa", "ef_dora", "am_michael", "af_heart"];
const STEP_LABEL: Record<string, string> = {
  storyboard: "Guion y storyboard", blender: "Blender", voice: "Voz", align: "Subtítulos", music: "Música y SFX", mix: "Mezcla", done: "Listo",
};

type Tab = "style" | "scenes" | "assets" | "export";
type Job = { id: string; kind: "new" | "build"; pct: number; msg: string; step: string; log: string[]; status: string };

export const App: React.FC = () => {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [data, setData] = useState<ProjectData | null>(null);
  const [spec, setSpec] = useState<ProjectSpec | null>(null);
  const [format, setFormat] = useState<FormatId>("9x16");
  const [tab, setTab] = useState<Tab>("scenes");
  const [sel, setSel] = useState(0);
  const [frame, setFrame] = useState(0);
  const [job, setJob] = useState<Job | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [saved, setSaved] = useState(true);
  const player = useRef<PlayerRef>(null);
  const dirty = useRef(false);

  const refreshList = useCallback(() => api.list().then(setProjects), []);
  const load = useCallback(async (id: string) => {
    const d = await api.get(id);
    setData(d);
    setSpec(d.spec);
    setCurrent(id);
    setFormat(d.spec.formats[0] ?? "9x16");
    setSel(0);
    dirty.current = false;
  }, []);

  useEffect(() => {
    refreshList().then(() => undefined);
  }, [refreshList]);
  useEffect(() => {
    if (!current && projects.length) load(projects[0].id);
  }, [projects, current, load]);

  // Autosave edits.
  useEffect(() => {
    if (!spec || !current || !dirty.current) return;
    setSaved(false);
    const t = setTimeout(() => api.save(current, spec).then(() => setSaved(true)), 600);
    return () => clearTimeout(t);
  }, [spec, current]);

  const edit = (fn: (s: ProjectSpec) => ProjectSpec) => {
    dirty.current = true;
    setSpec((s) => (s ? fn(structuredClone(s)) : s));
    setData((d) => (d ? { ...d, stale: true } : d));
  };
  const editScene = (i: number, patch: Partial<SceneSpec>) =>
    edit((s) => {
      s.scenes[i] = { ...s.scenes[i], ...patch };
      return s;
    });

  const preview = useMemo(() => {
    if (!spec) return null;
    if (data?.resolved && !data.stale) return data.resolved;
    return resolveForPreview(spec);
  }, [spec, data]);

  useEffect(() => {
    const p = player.current;
    if (!p) return;
    const on = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    p.addEventListener("frameupdate", on);
    return () => p.removeEventListener("frameupdate", on);
  }, [preview, format]);

  const followJob = (id: string, kind: Job["kind"]) => {
    setJob({ id, kind, pct: 0, msg: "Iniciando…", step: "start", log: [], status: "running" });
    api.follow(id, (e: JobEvent) =>
      setJob((j) => {
        if (!j) return j;
        const n = { ...j };
        if (e.type === "snapshot") Object.assign(n, { pct: e.pct ?? 0, msg: e.msg ?? "", step: e.step ?? "", log: e.log ?? [], status: e.status ?? "running" });
        if (e.type === "progress") Object.assign(n, { pct: e.pct ?? n.pct, msg: e.msg ?? n.msg, step: e.step ?? n.step });
        if (e.type === "log" && e.line) n.log = [...n.log.slice(-200), e.line];
        if (e.type === "end") {
          n.status = e.status ?? "done";
          if (kind === "new" && e.result) {
            setShowNew(false);
            refreshList().then(() => load(e.result!));
          }
          if (kind === "build" && current) load(current);
        }
        return n;
      }),
    );
  };

  const accent = spec?.brand.accent ?? "#ff1a2d";
  const fmt = FORMATS[format];
  const scenes = preview?.scenes ?? [];
  const total = preview?.durationInFrames ?? 1;
  const fps = preview?.fps ?? 30;
  const activeScene = scenes.findIndex((s) => frame >= s.from && frame < s.from + s.durationInFrames);

  return (
    <div className="app" style={{ ["--accent" as string]: accent }}>
      <aside className="sidebar">
        <div className="brandmark">
          <span className="dot" />
          <div>
            <b>Creative Studio</b>
            <small>Claude · local</small>
          </div>
        </div>
        <button className="btn primary wide" onClick={() => setShowNew(true)}>
          + Nuevo proyecto
        </button>
        <div className="label">Proyectos</div>
        <nav className="projects">
          {projects.map((p) => (
            <button key={p.id} className={`proj ${p.id === current ? "on" : ""}`} onClick={() => load(p.id)}>
              <span className="swatch" style={{ background: p.accent }} />
              <span className="ptitle">{p.title}</span>
              <span className="pstyle">{STYLES[p.style as StyleId]?.name ?? p.style}</span>
            </button>
          ))}
          {!projects.length && <p className="muted small">Aún no hay proyectos.</p>}
        </nav>
        <div className="sidefoot muted small">Kokoro · Whisper · Remotion · Three.js · Blender · FFmpeg</div>
      </aside>

      <main className="stage">
        {spec && preview ? (
          <>
            <header className="stagehead">
              <div>
                <h1>{spec.title}</h1>
                <p className="muted small">
                  {STYLES[spec.style].name} · {(total / fps).toFixed(1)} s · {scenes.length} escenas ·{" "}
                  {data?.stale ? <span className="warn">vista previa sin audio (renderiza para voz y subtítulos)</span> : <span className="ok">audio y subtítulos sincronizados</span>}
                </p>
              </div>
              <div className="seg">
                {(Object.keys(FORMATS) as FormatId[]).map((f) => (
                  <button key={f} className={f === format ? "on" : ""} onClick={() => setFormat(f)}>
                    {FORMAT_LABEL[f]}
                  </button>
                ))}
              </div>
            </header>
            <div className="viewport">
              <div className="playerwrap" style={{ aspectRatio: `${fmt.width} / ${fmt.height}` }}>
                <Player
                  ref={player}
                  component={Film}
                  inputProps={{ project: preview, format }}
                  durationInFrames={Math.max(1, total)}
                  fps={fps}
                  compositionWidth={fmt.width}
                  compositionHeight={fmt.height}
                  style={{ width: "100%", height: "100%" }}
                  controls
                  loop
                  acknowledgeRemotionLicense
                />
              </div>
            </div>
            <div className="timeline">
              {scenes.map((s, i) => (
                <button
                  key={s.id}
                  className={`clip ${i === sel ? "sel" : ""} ${i === activeScene ? "live" : ""}`}
                  style={{ flexGrow: s.durationInFrames }}
                  onClick={() => {
                    setSel(i);
                    setTab("scenes");
                    player.current?.seekTo(s.from + Math.round(s.durationInFrames * 0.45));
                  }}
                >
                  <span className="ck">{s.kind}</span>
                  <span className="ct">{(s.title || s.stat?.value || s.vo || s.id).replace("\n", " ")}</span>
                  <span className="cd">{(s.durationInFrames / fps).toFixed(1)} s</span>
                </button>
              ))}
              <div className="playhead" style={{ left: `calc(22px + (100% - 44px) * ${frame / total})` }} />
            </div>
          </>
        ) : (
          <div className="empty">
            <h1>Crea tu primer vídeo</h1>
            <p className="muted">Describe la idea; el estudio escribe el guion, la voz, la música y lo anima.</p>
            <button className="btn primary" onClick={() => setShowNew(true)}>
              + Nuevo proyecto
            </button>
          </div>
        )}
      </main>

      <aside className="inspector">
        {spec && current && (
          <>
            <div className="tabs">
              {(["scenes", "style", "assets", "export"] as Tab[]).map((t) => (
                <button key={t} className={t === tab ? "on" : ""} onClick={() => setTab(t)}>
                  {{ scenes: "Escenas", style: "Estilo", assets: "Recursos", export: "Exportar" }[t]}
                </button>
              ))}
              <span className={`savestate ${saved ? "" : "pending"}`}>{saved ? "Guardado" : "Guardando…"}</span>
            </div>
            <div className="panel">
              {tab === "scenes" && <ScenesPanel spec={spec} sel={sel} setSel={setSel} editScene={editScene} edit={edit} />}
              {tab === "style" && <StylePanel spec={spec} edit={edit} />}
              {tab === "assets" && <AssetsPanel id={current} spec={spec} sel={sel} editScene={editScene} edit={edit} />}
              {tab === "export" && (
                <ExportPanel
                  id={current}
                  spec={spec}
                  data={data}
                  job={job?.kind === "build" ? job : null}
                  edit={edit}
                  onBuild={(body) => api.build(current, body).then((r) => followJob(r.job, "build")).catch((e) => alert(e.message))}
                />
              )}
            </div>
          </>
        )}
      </aside>

      {showNew && <NewProject onClose={() => setShowNew(false)} job={job?.kind === "new" ? job : null} onCreate={(body) => api.create(body).then((r) => followJob(r.job, "new"))} />}
    </div>
  );
};

// ------------------------------------------------------------------ panels
const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint && <small className="muted">{hint}</small>}
  </label>
);

const ScenesPanel: React.FC<{
  spec: ProjectSpec;
  sel: number;
  setSel: (i: number) => void;
  editScene: (i: number, p: Partial<SceneSpec>) => void;
  edit: (fn: (s: ProjectSpec) => ProjectSpec) => void;
}> = ({ spec, sel, setSel, editScene, edit }) => {
  const s = spec.scenes[Math.min(sel, spec.scenes.length - 1)];
  if (!s) return null;
  const i = spec.scenes.indexOf(s);
  return (
    <div className="stack">
      <div className="scenechips">
        {spec.scenes.map((x, k) => (
          <button key={x.id} className={k === i ? "on" : ""} onClick={() => setSel(k)}>
            {k + 1}. {x.id}
          </button>
        ))}
      </div>
      <div className="row2">
        <Field label="Tipo">
          <select value={s.kind} onChange={(e) => editScene(i, { kind: e.target.value as SceneKind })}>
            {KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
        </Field>
        <Field label="Duración mín. (s)">
          <input type="number" step="0.1" min="1" max="15" value={s.duration} onChange={(e) => editScene(i, { duration: Number(e.target.value) })} />
        </Field>
      </div>
      <Field label="Locución" hint="Escribe los números con letras para que la voz los lea bien.">
        <textarea rows={2} value={s.vo ?? ""} onChange={(e) => editScene(i, { vo: e.target.value })} />
      </Field>
      <Field label="Antetítulo">
        <input value={s.kicker ?? ""} onChange={(e) => editScene(i, { kicker: e.target.value })} />
      </Field>
      <Field label="Título" hint="Salto de línea con Intro.">
        <textarea rows={2} value={s.title ?? ""} onChange={(e) => editScene(i, { title: e.target.value })} />
      </Field>
      <div className="row2">
        <Field label="Dato (valor)">
          <input value={s.stat?.value ?? ""} onChange={(e) => editScene(i, { stat: e.target.value ? { value: e.target.value, label: s.stat?.label ?? "" } : undefined })} />
        </Field>
        <Field label="Dato (etiqueta)">
          <input value={s.stat?.label ?? ""} onChange={(e) => s.stat && editScene(i, { stat: { ...s.stat, label: e.target.value } })} />
        </Field>
      </div>
      <div className="row2">
        <Field label="Cámara 3D">
          <select value={s.camera ?? "hero-front"} onChange={(e) => editScene(i, { camera: e.target.value as CameraShot })}>
            {CAMERAS.map((k) => <option key={k}>{k}</option>)}
          </select>
        </Field>
        <Field label="Transición de salida">
          <select value={s.transitionOut ?? "cut"} onChange={(e) => editScene(i, { transitionOut: e.target.value as TransitionId })}>
            {TRANSITIONS.map((k) => <option key={k}>{k}</option>)}
          </select>
        </Field>
      </div>
      {s.media && (
        <div className="mediatag">
          Recurso: {s.media.src}
          <button className="link" onClick={() => editScene(i, { media: undefined })}>quitar</button>
        </div>
      )}
      <div className="row2">
        <button
          className="btn"
          onClick={() =>
            edit((p) => {
              p.scenes.splice(i + 1, 0, { id: `escena${p.scenes.length + 1}`, kind: "feature", duration: 3.5, camera: "hero-front", title: "Nueva escena", vo: "", transitionOut: "flash" });
              return p;
            })
          }
        >
          + Escena después
        </button>
        <button
          className="btn ghost"
          disabled={spec.scenes.length < 2}
          onClick={() => {
            edit((p) => {
              p.scenes.splice(i, 1);
              return p;
            });
            setSel(Math.max(0, i - 1));
          }}
        >
          Eliminar escena
        </button>
      </div>
    </div>
  );
};

const StylePanel: React.FC<{ spec: ProjectSpec; edit: (fn: (s: ProjectSpec) => ProjectSpec) => void }> = ({ spec, edit }) => (
  <div className="stack">
    <div className="stylegrid">
      {(Object.keys(STYLES) as StyleId[]).map((id) => {
        const st = STYLES[id];
        return (
          <button key={id} className={`stylecard ${spec.style === id ? "on" : ""}`} onClick={() => edit((s) => ({ ...s, style: id }))}>
            <div className="swatches" style={{ background: st.palette.bg2 }}>
              <span style={{ background: st.palette.accent }} />
              <span style={{ background: st.palette.text }} />
              <em style={{ fontFamily: st.fonts.display, color: st.palette.text }}>Aa</em>
            </div>
            <b>{st.name}</b>
            <small className="muted">{st.description}</small>
          </button>
        );
      })}
    </div>
    <div className="label">Marca</div>
    <div className="row2">
      <Field label="Nombre"><input value={spec.brand.name} onChange={(e) => edit((s) => ({ ...s, brand: { ...s.brand, name: e.target.value } }))} /></Field>
      <Field label="Producto"><input value={spec.brand.product ?? ""} onChange={(e) => edit((s) => ({ ...s, brand: { ...s.brand, product: e.target.value } }))} /></Field>
    </div>
    <div className="row2">
      <Field label="Color de acento"><input type="color" value={spec.brand.accent} onChange={(e) => edit((s) => ({ ...s, brand: { ...s.brand, accent: e.target.value } }))} /></Field>
      <Field label="Llamada a la acción"><input value={spec.brand.cta ?? ""} onChange={(e) => edit((s) => ({ ...s, brand: { ...s.brand, cta: e.target.value } }))} /></Field>
    </div>
    <Field label="Eslogan"><input value={spec.brand.tagline ?? ""} onChange={(e) => edit((s) => ({ ...s, brand: { ...s.brand, tagline: e.target.value } }))} /></Field>
    <div className="label">Voz y música</div>
    <div className="row2">
      <Field label="Voz (Kokoro, local)">
        <select value={spec.voice.voice} onChange={(e) => edit((s) => ({ ...s, voice: { ...s.voice, voice: e.target.value } }))}>
          {VOICES.map((v) => <option key={v}>{v}</option>)}
        </select>
      </Field>
      <Field label="Velocidad">
        <input type="number" step="0.02" min="0.8" max="1.2" value={spec.voice.speed} onChange={(e) => edit((s) => ({ ...s, voice: { ...s.voice, speed: Number(e.target.value) } }))} />
      </Field>
    </div>
    <div className="row2">
      <Field label="Tempo (BPM)">
        <input type="number" min="70" max="140" value={spec.music.bpm} onChange={(e) => edit((s) => ({ ...s, music: { ...s.music, bpm: Number(e.target.value) } }))} />
      </Field>
      <Field label="Subtítulos">
        <select value={spec.captions ? "si" : "no"} onChange={(e) => edit((s) => ({ ...s, captions: e.target.value === "si" }))}>
          <option value="si">Animados</option>
          <option value="no">Sin subtítulos</option>
        </select>
      </Field>
    </div>
  </div>
);

const AssetsPanel: React.FC<{
  id: string;
  spec: ProjectSpec;
  sel: number;
  editScene: (i: number, p: Partial<SceneSpec>) => void;
  edit: (fn: (s: ProjectSpec) => ProjectSpec) => void;
}> = ({ id, spec, sel, editScene, edit }) => {
  const [files, setFiles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  useEffect(() => {
    api.assets(id).then((r) => setFiles(r.files));
  }, [id]);
  const send = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    await api.upload(id, list);
    setFiles((await api.assets(id)).files);
    setBusy(false);
  };
  const kind = (f: string) => (/\.(mp4|mov|webm|mkv)$/i.test(f) ? "video" : /\.(wav|mp3|m4a|aac|ogg|flac)$/i.test(f) ? "audio" : "image");
  return (
    <div className="stack">
      <label
        className={`drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          send(e.dataTransfer.files);
        }}
      >
        <input type="file" multiple accept="image/*,video/*,audio/*" onChange={(e) => send(e.target.files)} hidden />
        <b>{busy ? "Subiendo…" : "Arrastra imágenes, vídeos o música"}</b>
        <small className="muted">o haz clic para elegir archivos</small>
      </label>
      <div className="assetgrid">
        {files.map((f) => {
          const k = kind(f);
          return (
            <div key={f} className="asset">
              {k === "image" && <img src={`/${f}`} alt="" />}
              {k === "video" && <video src={`/${f}`} muted />}
              {k === "audio" && <div className="audioicon">♪</div>}
              <small title={f}>{f.split("/").pop()}</small>
              {k === "audio" ? (
                <button className="link" onClick={() => edit((s) => ({ ...s, music: { ...s.music, mode: "file", file: f } }))}>
                  {spec.music.file === f ? "✓ música" : "Usar como música"}
                </button>
              ) : (
                <button className="link" onClick={() => editScene(sel, { media: { src: f, type: k as "image" | "video" } })}>
                  Usar en escena {sel + 1}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {spec.music.mode === "file" && (
        <button className="btn ghost" onClick={() => edit((s) => ({ ...s, music: { ...s.music, mode: "procedural", file: undefined } }))}>
          Volver a música procedural
        </button>
      )}
    </div>
  );
};

const ExportPanel: React.FC<{
  id: string;
  spec: ProjectSpec;
  data: ProjectData | null;
  job: Job | null;
  edit: (fn: (s: ProjectSpec) => ProjectSpec) => void;
  onBuild: (body: Record<string, unknown>) => void;
}> = ({ spec, data, job, edit, onBuild }) => {
  const [profile, setProfile] = useState("auto");
  const running = job?.status === "running";
  const toggle = (f: FormatId) =>
    edit((s) => ({ ...s, formats: s.formats.includes(f) ? s.formats.filter((x) => x !== f) : [...s.formats, f] }));
  const logRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    logRef.current?.scrollTo(0, 1e9);
  }, [job?.log.length]);
  return (
    <div className="stack">
      <div className="label">Formatos</div>
      <div className="checks">
        {(Object.keys(FORMATS) as FormatId[]).map((f) => (
          <label key={f} className={`check ${spec.formats.includes(f) ? "on" : ""}`}>
            <input type="checkbox" checked={spec.formats.includes(f)} onChange={() => toggle(f)} />
            <span>{FORMAT_LABEL[f]}</span>
            <small className="muted">{FORMATS[f].width}×{FORMATS[f].height}</small>
          </label>
        ))}
      </div>
      <Field label="Perfil de hardware" hint="Auto: GTX 1660 Ti → NVENC + CUDA; sin NVIDIA → CPU.">
        <select value={profile} onChange={(e) => setProfile(e.target.value)}>
          <option value="auto">Automático</option>
          <option value="pc-ryzen5-5600gt-gtx1660ti">Ryzen 5 5600GT + GTX 1660 Ti</option>
          <option value="cpu-container">Solo CPU</option>
        </select>
      </Field>
      <div className="row2">
        <button className="btn ghost" disabled={running} onClick={() => onBuild({ profile, audioOnly: true })}>
          Solo voz y audio
        </button>
        <button className="btn primary" disabled={running || !spec.formats.length} onClick={() => onBuild({ profile, formats: spec.formats })}>
          {running ? "Renderizando…" : "Renderizar vídeo"}
        </button>
      </div>
      {job && (
        <div className="jobbox">
          <div className="jobhead">
            <b>{job.status === "running" ? STEP_LABEL[job.step] ?? job.step.replace("render-", "Render ") : job.status === "done" ? "Completado" : "Error"}</b>
            <span>{Math.round(job.pct)}%</span>
          </div>
          <div className="bar"><i style={{ width: `${job.pct}%` }} /></div>
          <small className="muted">{job.msg}</small>
          <pre ref={logRef} className="log">{job.log.join("\n")}</pre>
          {running && <button className="link" onClick={() => api.cancel(job.id)}>Cancelar</button>}
        </div>
      )}
      {!!data?.exports.filter((e) => e.endsWith(".mp4")).length && (
        <>
          <div className="label">Exportaciones</div>
          {data.exports.filter((e) => e.endsWith(".mp4")).map((e) => {
            const out = data.report?.outputs.find((o) => e.endsWith(o.file.split("/").pop()!));
            return (
              <a key={e} className="exportrow" href={e} download>
                <b>{e.split("/").pop()}</b>
                {out && <small className="muted">{out.video} · {out.duration}s · {out.loudness?.lufs} LUFS · {out.encoder}</small>}
              </a>
            );
          })}
        </>
      )}
    </div>
  );
};

const NewProject: React.FC<{ onClose: () => void; onCreate: (b: Record<string, unknown>) => void; job: Job | null }> = ({ onClose, onCreate, job }) => {
  const [description, setDescription] = useState("");
  const [brand, setBrand] = useState("");
  const [product, setProduct] = useState("");
  const [style, setStyle] = useState<StyleId>("cinematic-premium");
  const [accent, setAccent] = useState(STYLES["cinematic-premium"].palette.accent);
  const [formats, setFormats] = useState<FormatId[]>(["9x16"]);
  const [useClaude, setUseClaude] = useState(true);
  const running = job?.status === "running";
  return (
    <div className="modalbg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Nuevo proyecto</h2>
        <p className="muted small">Describe el vídeo. Claude escribe guion, storyboard, locución y planos; luego lo ajustas todo aquí.</p>
        <Field label="Descripción">
          <textarea rows={4} autoFocus placeholder="Anuncio de 25 s para el nuevo reloj deportivo de Nordik: noche, neón, energía…" value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="row3">
          <Field label="Marca"><input value={brand} onChange={(e) => setBrand(e.target.value)} /></Field>
          <Field label="Producto"><input value={product} onChange={(e) => setProduct(e.target.value)} /></Field>
          <Field label="Acento"><input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} /></Field>
        </div>
        <Field label="Estilo">
          <select
            value={style}
            onChange={(e) => {
              const st = e.target.value as StyleId;
              setStyle(st);
              setAccent(STYLES[st].palette.accent);
            }}
          >
            {(Object.keys(STYLES) as StyleId[]).map((s) => <option key={s} value={s}>{STYLES[s].name}</option>)}
          </select>
        </Field>
        <div className="checks inline">
          {(Object.keys(FORMATS) as FormatId[]).map((f) => (
            <label key={f} className={`check ${formats.includes(f) ? "on" : ""}`}>
              <input type="checkbox" checked={formats.includes(f)} onChange={() => setFormats((x) => (x.includes(f) ? x.filter((y) => y !== f) : [...x, f]))} />
              <span>{FORMAT_LABEL[f]}</span>
            </label>
          ))}
        </div>
        <label className="toggle">
          <input type="checkbox" checked={useClaude} onChange={(e) => setUseClaude(e.target.checked)} />
          <span>Escribir el guion con Claude Code (si no, plantilla local)</span>
        </label>
        {job && <div className="bar"><i style={{ width: `${running ? Math.max(8, job.pct) : 100}%` }} /></div>}
        {job?.status === "error" && <pre className="log">{job.log.slice(-8).join("\n")}</pre>}
        <div className="modalfoot">
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button
            className="btn primary"
            disabled={!description.trim() || running || !formats.length}
            onClick={() => onCreate({ description, brand, product, accent, style, formats, useClaude })}
          >
            {running ? "Escribiendo guion…" : "Crear proyecto"}
          </button>
        </div>
      </div>
    </div>
  );
};
