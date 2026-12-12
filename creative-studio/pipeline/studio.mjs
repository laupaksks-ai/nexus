#!/usr/bin/env node
// Claude Creative Studio — pipeline orchestrator.
//
//   node pipeline/studio.mjs doctor
//   node pipeline/studio.mjs new "anuncio de 20 s para una cafetería" --style minimalist-luxury --formats 9x16,1x1
//   node pipeline/studio.mjs build tecnolau [--formats 9x16,16x9,1x1] [--profile auto] [--blender] [--audio-only]
//
// build: (Blender model/still) -> voice (Kokoro) -> timeline -> Whisper word timing ->
//        procedural score + SFX -> mix & master (-14 LUFS) -> Remotion render per format ->
//        final encode (NVENC on NVIDIA, x264 otherwise) -> QA (ffprobe, loudness, contact sheet).
// Progress lines start with "PROGRESS " + JSON so the web UI can follow along.

import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IS_WIN = process.platform === "win32";
const PY = path.join(ROOT, ".venv", IS_WIN ? "Scripts/python.exe" : "bin/python");
const FORMATS = { "9x16": [1080, 1920], "16x9": [1920, 1080], "1x1": [1080, 1080] };
const STYLE_ACCENT = { "cinematic-premium": "#d9b26f", "futuristic-tech": "#ff1a2d", "minimalist-luxury": "#c8b48a", "realistic-3d": "#4da3ff", "high-energy": "#ff2a1a", "social-viral": "#ff2a1a" };
const STYLES = ["cinematic-premium", "futuristic-tech", "minimalist-luxury", "realistic-3d", "high-energy", "social-viral"];

const env = {
  ...process.env,
  HF_HOME: process.env.HF_HOME || path.join(ROOT, "models", "hf"),
  HF_HUB_DISABLE_XET: process.env.HF_HUB_DISABLE_XET || "1",
  HYPERFRAMES_NO_TELEMETRY: "1",
  DO_NOT_TRACK: "1",
};

const progress = (step, pct, msg) => console.log(`PROGRESS ${JSON.stringify({ step, pct, msg })}`);
const log = (...a) => console.log(...a);
const die = (msg) => {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
};

const parseArgs = (argv) => {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
      out[k] = v;
    } else out._.push(a);
  }
  return out;
};

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd: ROOT, env, stdio: opts.capture ? "pipe" : "inherit", encoding: "utf8", shell: false, ...opts });
  if (r.status !== 0) die(`${cmd} ${args.slice(0, 3).join(" ")} … failed (exit ${r.status})\n${r.stderr || ""}`);
  return r.stdout || "";
};

const has = (cmd, args = ["--version"]) => {
  try {
    execFileSync(cmd, args, { stdio: "pipe", env, shell: IS_WIN });
    return true;
  } catch {
    return false;
  }
};

const ffmpegEncoders = () => {
  try {
    return execFileSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8", env });
  } catch {
    return "";
  }
};

const nvidiaGpu = () => {
  try {
    return execFileSync("nvidia-smi", ["--query-gpu=name,memory.total,driver_version", "--format=csv,noheader"], { encoding: "utf8" }).trim();
  } catch {
    return "";
  }
};

const findChrome = () => {
  if (process.env.REMOTION_BROWSER_EXECUTABLE) return process.env.REMOTION_BROWSER_EXECUTABLE;
  const candidates = ["/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell"];
  return candidates.find((c) => fs.existsSync(c)) || "";
};

const loadProfile = (name) => {
  const dir = path.join(ROOT, "profiles");
  let pick = name;
  if (!name || name === "auto") pick = nvidiaGpu() ? "pc-ryzen5-5600gt-gtx1660ti" : "cpu-container";
  const file = path.join(dir, `${pick}.json`);
  if (!fs.existsSync(file)) die(`profile not found: ${file}`);
  const p = JSON.parse(fs.readFileSync(file, "utf8"));
  // Encoder availability check: fall back if NVENC is not usable.
  if (p.encoder.video === "h264_nvenc") {
    const ok = ffmpegEncoders().includes("h264_nvenc") && spawnSync("ffmpeg", ["-hide_banner", "-f", "lavfi", "-i", "color=s=256x256:d=0.1", "-c:v", "h264_nvenc", "-f", "null", "-"], { env }).status === 0;
    if (!ok) p.encoder.video = p.encoder.fallback;
  }
  return { ...p, id: pick };
};

// ---------------------------------------------------------------- doctor
const doctor = () => {
  const rows = [];
  const check = (name, ok, detail) => rows.push([ok ? "✓" : "✗", name, detail]);
  check("Node.js", true, process.version);
  check("FFmpeg", has("ffmpeg", ["-version"]), has("ffmpeg", ["-version"]) ? execFileSync("ffmpeg", ["-version"], { encoding: "utf8" }).split("\n")[0] : "install ffmpeg");
  const enc = ffmpegEncoders();
  check("NVENC (h264_nvenc)", enc.includes("h264_nvenc"), enc.includes("h264_nvenc") ? "available in this ffmpeg build" : "not in this build (x264 fallback)");
  const gpu = nvidiaGpu();
  check("NVIDIA GPU", !!gpu, gpu || "none detected (CPU paths)");
  check("Python venv", fs.existsSync(PY), PY);
  check("Kokoro TTS model", fs.existsSync(path.join(ROOT, "models/kokoro-v1.0.onnx")), "models/kokoro-v1.0.onnx");
  const hf = path.join(env.HF_HOME, "hub");
  check("Whisper model (small)", fs.existsSync(hf) && fs.readdirSync(hf).some((d) => d.includes("whisper")), hf);
  check("Blender", has("blender", ["--version"]), has("blender", ["--version"]) ? execFileSync("blender", ["--version"], { encoding: "utf8" }).split("\n")[0] : "install Blender 4.x (blender.org)");
  check("Phone model (GLB)", fs.existsSync(path.join(ROOT, "public/models/phone.glb")), "public/models/phone.glb");
  check("Chrome for Remotion", true, findChrome() || "Remotion-managed (downloads on first render)");
  check("OpenMontage", fs.existsSync(path.join(ROOT, "tools/OpenMontage/.venv")), "tools/OpenMontage");
  check("HyperFrames CLI", true, "npx hyperframes (telemetry off via HYPERFRAMES_NO_TELEMETRY=1)");
  for (const [s, n, d] of rows) log(`${s} ${n.padEnd(24)} ${d}`);
  log(`\nCPU: ${os.cpus()[0]?.model} × ${os.cpus().length} · RAM ${(os.totalmem() / 2 ** 30).toFixed(1)} GB · profile auto → ${loadProfile("auto").id}`);
};


// Offline storyboard template: used when the Claude CLI is not available.
const templateProject = (description, args) => {
  const brand = args.brand || "Marca";
  const product = args.product || "";
  const style = STYLES.includes(args.style) ? args.style : "cinematic-premium";
  const full = product ? `${brand} ${product}` : brand;
  const phone = /m[oó]vil|smartphone|tel[eé]fono|phone|celular/i.test(description);
  const cam = (c) => (phone ? c : "none");
  const tr = { "futuristic-tech": ["flash", "glitch", "whip", "wipe"], "high-energy": ["flash", "whip", "glitch", "cut"], "social-viral": ["whip", "flash", "glitch", "cut"], "minimalist-luxury": ["fade", "light-leak", "fade", "light-leak"], "realistic-3d": ["fade", "light-leak", "whip", "fade"], "cinematic-premium": ["light-leak", "fade", "whip", "light-leak"] }[style];
  return {
    id: "",
    title: `${full} — anuncio`,
    generator: "template",
    brand: { name: brand, product, accent: args.accent || STYLE_ACCENT[style], secondary: "#ffffff", tagline: "Hecho para destacar.", cta: "Descúbrelo ya" },
    style,
    formats: ["9x16"],
    fps: 30,
    language: "es",
    voice: { engine: "kokoro", voice: "em_alex", speed: 0.95 },
    music: { mode: "procedural", bpm: style === "high-energy" || style === "social-viral" ? 120 : 100, mood: "dark-pulse" },
    captions: true,
    scenes: [
      { id: "hook", kind: "hook", duration: 3.5, camera: cam("silhouette-rise"), kicker: `${brand} presenta`, title: "Algo nuevo\nestá llegando", vo: "Algo nuevo está llegando.", transitionOut: tr[0] },
      { id: "reveal", kind: "reveal", duration: 3.4, camera: cam("orbit-reveal"), title: full.replace(" ", "\n"), vo: `Esto es ${full}.`, transitionOut: tr[1] },
      { id: "feature1", kind: "feature", duration: 3.6, camera: cam("screen-push"), kicker: "Diseño", title: "Pensado\nal detalle", vo: "Pensado al detalle, de principio a fin.", transitionOut: tr[2] },
      { id: "feature2", kind: "macro", duration: 3.6, camera: cam("macro-lens"), kicker: "Calidad", title: "Sin\nconcesiones", vo: "Calidad sin concesiones.", transitionOut: tr[3] },
      { id: "end", kind: "endcard", duration: 4.4, camera: cam("hero-back"), vo: `${full}. Hecho para destacar.` },
    ],
    brief: description,
  };
};

// ---------------------------------------------------------------- new (description -> project.json via Claude Code)
const SCHEMA_HINT = fs.readFileSync(path.join(ROOT, "pipeline", "project.schema.md"), "utf8");

const newProject = (args) => {
  const description = args._[1];
  if (!description) die('usage: new "<description>" [--style id] [--formats 9x16,16x9] [--id slug]');
  const id = (args.id || description.toLowerCase().normalize("NFD").replace(/[^\w\s-]/g, "").trim().split(/\s+/).slice(0, 4).join("-")).slice(0, 40);
  const style = args.style && STYLES.includes(args.style) ? args.style : "";
  const formats = (args.formats || "9x16").split(",");
  const prompt = `${SCHEMA_HINT}\n\nBrief: ${description}\nProject id: ${id}\n${style ? `Style: ${style}\n` : ""}Formats: ${JSON.stringify(formats)}\nReturn only the JSON object.`;
  let spec;
  if (!args.template && has("claude", ["--version"])) {
    progress("storyboard", 5, "Claude escribe guion y storyboard");
    // Prompt via stdin: safe on Windows, where an npm-installed claude is a .cmd run through the shell.
    const r = spawnSync("claude", ["-p", "--output-format", "text"], { cwd: ROOT, env, encoding: "utf8", timeout: 240000, input: prompt, shell: IS_WIN });
    const out = r.stdout || "";
    try {
      spec = JSON.parse(out.slice(out.indexOf("{"), out.lastIndexOf("}") + 1));
      spec.generator = "claude";
    } catch {
      log(`Claude CLI gave no valid JSON (exit ${r.status}); using the built-in template.`);
    }
  }
  if (!spec) spec = templateProject(description, args);
  if (args.brand) spec.brand = { ...spec.brand, name: args.brand };
  if (args.product) spec.brand = { ...spec.brand, product: args.product };
  if (args.accent) spec.brand = { ...spec.brand, accent: args.accent };
  spec.id = id;
  spec.formats = formats;
  if (style) spec.style = style;
  const dir = path.join(ROOT, "projects", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "project.json"), JSON.stringify(spec, null, 2));
  log(`✓ projects/${id}/project.json (${spec.scenes?.length} scenes, style ${spec.style}, ${spec.generator})`);
  console.log(`PROJECT ${id}`);
  return id;
};

// ---------------------------------------------------------------- build
const LEAD = { hook: 0.55, endcard: 0.35 };
const TAIL = { endcard: 1.5, energy: 0.5 };

const buildTimeline = (spec, durations) => {
  const fps = spec.fps || 30;
  let cursor = 0;
  const scenes = spec.scenes.map((s) => {
    const lead = LEAD[s.kind] ?? 0.3;
    const tail = TAIL[s.kind] ?? 0.45;
    const vo = durations[s.id] || 0;
    const dur = Math.max(s.duration || 3, vo ? lead + vo + tail : 0);
    const frames = Math.round(dur * fps);
    const from = cursor;
    cursor += frames;
    return { ...s, from, durationInFrames: frames, voStart: vo ? from / fps + lead : undefined, voEnd: vo ? from / fps + lead + vo : undefined };
  });
  return { scenes, durationInFrames: cursor, fps };
};

const mixAndMaster = (dir, duration) => {
  const voice = path.join(dir, "voice.wav");
  const music = path.join(dir, "music.wav");
  const sfx = path.join(dir, "sfx.wav");
  const inputs = [];
  const parts = [];
  const labels = [];
  let i = 0;
  if (fs.existsSync(voice)) {
    inputs.push("-i", voice);
    parts.push(`[${i}:a]aformat=channel_layouts=stereo,highpass=f=80,equalizer=f=220:t=q:w=1:g=-2,equalizer=f=3200:t=q:w=1.2:g=2.5,acompressor=threshold=-20dB:ratio=3:attack=5:release=90:makeup=2,asplit=2[v][vsc]`);
    labels.push("[v]");
    i++;
  }
  if (fs.existsSync(music)) {
    inputs.push("-i", music);
    if (labels.includes("[v]")) {
      parts.push(`[${i}:a]volume=0.5[m0]`, `[m0][vsc]sidechaincompress=threshold=0.035:ratio=7:attack=25:release=350:makeup=1[m]`);
    } else parts.push(`[${i}:a]volume=0.6[m]`);
    labels.push("[m]");
    i++;
  } else if (labels.includes("[v]")) parts.push(`[vsc]anullsink`);
  if (fs.existsSync(sfx)) {
    inputs.push("-i", sfx);
    parts.push(`[${i}:a]volume=0.62[s]`);
    labels.push("[s]");
    i++;
  }
  const fadeStart = Math.max(0, duration - 0.9).toFixed(3);
  parts.push(`${labels.join("")}amix=inputs=${labels.length}:normalize=0:duration=longest,atrim=0:${duration.toFixed(3)},afade=t=out:st=${fadeStart}:d=0.9,alimiter=limit=0.95[pre]`);
  const pre = path.join(dir, "premix.wav");
  run("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", parts.join(";"), "-map", "[pre]", "-ar", "48000", pre]);
  // Two-pass loudness normalisation to -14 LUFS / -1 dBTP (social and YouTube targets).
  const meas = spawnSync("ffmpeg", ["-hide_banner", "-i", pre, "-af", "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8", env }).stderr;
  const m = JSON.parse(meas.slice(meas.lastIndexOf("{"), meas.lastIndexOf("}") + 1));
  const ln = `loudnorm=I=-14:TP=-1:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  const mix = path.join(dir, "mix.wav");
  run("ffmpeg", ["-y", "-v", "error", "-i", pre, "-af", ln, "-ar", "48000", mix]);
  return { measuredBefore: m.input_i };
};

const measureLoudness = (file) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", file, "-af", "loudnorm=I=-14:TP=-1:print_format=json", "-f", "null", "-"], { encoding: "utf8", env }).stderr;
  try {
    const m = JSON.parse(r.slice(r.lastIndexOf("{"), r.lastIndexOf("}") + 1));
    return { lufs: Number(m.input_i), truePeak: Number(m.input_tp) };
  } catch {
    return null;
  }
};

const renderFormat = async (resolvedFile, format, profile, outFile, startPct, spanPct) => {
  const tmp = outFile.replace(/\.mp4$/, ".master.mp4");
  const args = [
    "remotion", "render", "src/index.ts", `Film-${format}`, tmp,
    `--props=${resolvedFile}`,
    `--concurrency=${profile.remotion.concurrency}`,
    `--gl=${profile.remotion.gl}`,
    "--codec=h264", "--crf=14", `--x264-preset=${profile.remotion.x264Preset}`,
    "--audio-codec=aac", "--audio-bitrate=320k",
    `--offthreadvideo-cache-size-in-bytes=${profile.remotion.offthreadVideoCacheSizeInBytes}`,
    "--log=info",
  ];
  const chrome = findChrome();
  if (chrome) args.push(`--browser-executable=${chrome}`);
  await new Promise((resolve, reject) => {
    const p = spawn(IS_WIN ? "npx.cmd" : "npx", args, { cwd: ROOT, env, shell: IS_WIN });
    let last = -1;
    const onData = (buf) => {
      const s = buf.toString();
      const m = [...s.matchAll(/Rendered (\d+)\/(\d+)/g)].pop();
      if (m) {
        const pct = Math.round((Number(m[1]) / Number(m[2])) * 100);
        if (pct !== last && pct % 2 === 0) {
          last = pct;
          progress(`render-${format}`, startPct + (spanPct * pct) / 100, `Render ${format}: ${m[1]}/${m[2]} fotogramas`);
        }
      }
      if (/error/i.test(s) && !/Rendered/.test(s)) process.stderr.write(s);
    };
    p.stdout.on("data", onData);
    p.stderr.on("data", onData);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`remotion render exited ${code}`))));
  });
  // Final delivery encode: platform-friendly H.264 High, yuv420p, faststart.
  const enc = profile.encoder.video;
  const vArgs = enc === "h264_nvenc" ? ["-c:v", "h264_nvenc", ...profile.encoder.nvencArgs] : ["-c:v", "libx264", ...profile.encoder.x264Args, "-profile:v", "high", "-level", "4.2"];
  run("ffmpeg", ["-y", "-v", "error", "-i", tmp, ...vArgs, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-movflags", "+faststart", outFile]);
  fs.rmSync(tmp, { force: true });
  return enc;
};

const qa = (file, expectedSeconds, dir, format) => {
  const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_name,width,height,r_frame_rate,pix_fmt:format=duration,bit_rate", "-of", "json", file], { encoding: "utf8" }));
  const v = probe.streams.find((s) => s.width);
  const a = probe.streams.find((s) => !s.width);
  const dur = Number(probe.format.duration);
  const sheet = path.join(dir, `contact-${format}.jpg`);
  const cols = format === "16x9" ? 3 : 4;
  spawnSync("ffmpeg", ["-y", "-v", "error", "-i", file, "-vf", `fps=${(12 / dur).toFixed(4)},scale=${format === "16x9" ? 480 : 270}:-1,tile=${cols}x${Math.ceil(12 / cols)}`, "-frames:v", "1", sheet], { env });
  const loud = measureLoudness(file);
  return {
    file: path.relative(ROOT, file),
    video: `${v.codec_name} ${v.width}x${v.height} ${v.r_frame_rate} ${v.pix_fmt}`,
    audio: a ? a.codec_name : "none",
    duration: Number(dur.toFixed(2)),
    durationOk: Math.abs(dur - expectedSeconds) < 0.2,
    bitrateMbps: Number((Number(probe.format.bit_rate) / 1e6).toFixed(1)),
    loudness: loud,
    contactSheet: path.relative(ROOT, sheet),
  };
};

const build = async (args) => {
  const t0 = Date.now();
  const id = args._[1];
  if (!id) die("usage: build <project-id> [--formats 9x16,16x9,1x1] [--profile auto] [--blender] [--audio-only]");
  const projDir = path.join(ROOT, "projects", id);
  const spec = JSON.parse(fs.readFileSync(path.join(projDir, "project.json"), "utf8"));
  const formats = (args.formats ? String(args.formats).split(",") : spec.formats).filter((f) => FORMATS[f]);
  const profile = loadProfile(args.profile);
  const pub = path.join(ROOT, "public", "projects", id);
  const work = path.join(projDir, "work");
  fs.mkdirSync(pub, { recursive: true });
  fs.mkdirSync(work, { recursive: true });
  log(`▶ ${spec.title} · style ${spec.style} · formats ${formats.join(", ")} · profile ${profile.id} · encoder ${profile.encoder.video}`);

  if (args.blender) {
    progress("blender", 2, "Blender: modelo 3D y plano fotorrealista");
    const still = path.join(ROOT, "public", "renders", "hero_blender.png");
    run("blender", ["-b", "--factory-startup", "-P", "pipeline/blender/phone.py", "--", "--glb", "public/models/phone.glb", "--render", still, "--samples", String(profile.blender.samples), "--device", profile.blender.device, "--accent", spec.brand.accent]);
  }

  progress("voice", 8, "Voz: Kokoro sintetiza la locución");
  const specFile = path.join(work, "spec.json");
  fs.writeFileSync(specFile, JSON.stringify(spec));
  run(PY, ["pipeline/voice.py", "synth", "--project", specFile, "--out", work]);
  const durations = JSON.parse(fs.readFileSync(path.join(work, "durations.json"), "utf8"));

  const tl = buildTimeline(spec, durations);
  const duration = tl.durationInFrames / tl.fps;
  const hits = tl.scenes.slice(1).map((s) => s.from / tl.fps);
  const timeline = {
    duration,
    language: spec.language,
    bpm: spec.music?.bpm ?? 100,
    mood: spec.music?.mood ?? "dark-pulse",
    music: spec.music?.mode ?? "procedural",
    whisperDevice: profile.whisper.device,
    whisperModel: profile.whisper.model,
    scenes: tl.scenes.map((s) => ({ id: s.id, kind: s.kind, start: s.from / tl.fps, end: (s.from + s.durationInFrames) / tl.fps, transitionOut: s.transitionOut ?? "flash", stat: !!s.stat })),
    clips: tl.scenes.filter((s) => s.voStart !== undefined).map((s) => ({ id: s.id, start: s.voStart, text: s.vo })),
  };
  fs.writeFileSync(path.join(work, "timeline.json"), JSON.stringify(timeline, null, 2));

  progress("align", 22, "Whisper: tiempos de cada palabra para los subtítulos");
  if (timeline.clips.length) run(PY, ["pipeline/voice.py", "align", "--timeline", path.join(work, "timeline.json"), "--out", work]);
  else if (profile.whisper.device === "cuda") void 0;

  progress("music", 30, "Música y efectos de sonido procedurales");
  run(PY, ["pipeline/audio_synth.py", "--timeline", path.join(work, "timeline.json"), "--out", work]);
  if (spec.music?.mode === "file" && spec.music.file) {
    // User track: any format -> 48 kHz stereo WAV, trimmed to the film, with a short fade-out.
    run("ffmpeg", ["-y", "-v", "error", "-i", path.join(ROOT, "public", spec.music.file), "-t", duration.toFixed(3), "-af", `afade=t=out:st=${Math.max(0, duration - 1.5).toFixed(3)}:d=1.5,loudnorm=I=-16:TP=-2`, "-ar", "48000", "-ac", "2", path.join(work, "music.wav")]);
  }
  if (spec.music?.mode === "none") fs.rmSync(path.join(work, "music.wav"), { force: true });

  progress("mix", 36, "Mezcla con ducking y master a -14 LUFS");
  mixAndMaster(work, duration);
  fs.copyFileSync(path.join(work, "mix.wav"), path.join(pub, "mix.wav"));

  const words = fs.existsSync(path.join(work, "words.json")) ? JSON.parse(fs.readFileSync(path.join(work, "words.json"), "utf8")) : [];
  const resolved = {
    ...spec,
    scenes: tl.scenes,
    durationInFrames: tl.durationInFrames,
    audio: { mix: `projects/${id}/mix.wav` },
    words,
    hits,
  };
  fs.writeFileSync(path.join(projDir, "resolved.json"), JSON.stringify(resolved, null, 2));
  log(`✓ timeline ${duration.toFixed(2)} s · ${tl.scenes.length} scenes · ${words.length} caption words`);
  if (args["audio-only"]) return;

  const exportDir = path.join(ROOT, "exports", id);
  fs.mkdirSync(exportDir, { recursive: true });
  const report = { project: id, style: spec.style, profile: profile.id, duration, outputs: [] };
  // Keep earlier outputs of formats not rendered in this run (same timeline only).
  const prevFile = path.join(exportDir, "report.json");
  if (fs.existsSync(prevFile)) {
    const prev = JSON.parse(fs.readFileSync(prevFile, "utf8"));
    if (Math.abs(prev.duration - duration) < 0.01) report.outputs = prev.outputs.filter((o) => !formats.some((f) => o.file.endsWith(`-${f}.mp4`)));
  }
  const span = 60 / formats.length;
  for (const [k, format] of formats.entries()) {
    const propsFile = path.join(work, `props-${format}.json`);
    fs.writeFileSync(propsFile, JSON.stringify({ project: resolved, format }));
    const out = path.join(exportDir, `${id}-${format}.mp4`);
    const tr = Date.now();
    const enc = await renderFormat(propsFile, format, profile, out, 38 + k * span, span);
    const q = qa(out, duration, exportDir, format);
    q.encoder = enc;
    q.renderSeconds = Math.round((Date.now() - tr) / 1000);
    report.outputs.push(q);
    fs.writeFileSync(path.join(exportDir, "report.json"), JSON.stringify(report, null, 2));
    log(`✓ ${q.file} · ${q.video} · ${q.duration}s · ${q.loudness?.lufs} LUFS · ${q.renderSeconds}s`);
  }
  report.totalSeconds = Math.round((Date.now() - t0) / 1000);
  fs.writeFileSync(path.join(exportDir, "report.json"), JSON.stringify(report, null, 2));
  progress("done", 100, "Listo");
  log(`\n✓ Done in ${report.totalSeconds}s → exports/${id}/`);
};

// ---------------------------------------------------------------- main
const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];
if (cmd === "doctor") doctor();
else if (cmd === "new") newProject(args);
else if (cmd === "build") build(args).catch((e) => die(e.message));
else {
  log("Claude Creative Studio\n  doctor | new \"<description>\" | build <project-id> [--formats ..] [--profile ..] [--blender]");
}
