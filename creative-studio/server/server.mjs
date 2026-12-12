// Claude Creative Studio — local server.
// Serves the web UI, the project files and a small JSON API; runs the pipeline
// (pipeline/studio.mjs) as child processes and streams their progress over SSE.
//
//   npm run ui            -> http://localhost:5178
//
// Listens on 127.0.0.1 only: the API runs local commands and is not meant for a network.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import multer from "multer";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 5178);
const PROJECTS = path.join(ROOT, "projects");
const PUBLIC = path.join(ROOT, "public");
const EXPORTS = path.join(ROOT, "exports");
const ID_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;

const app = express();
app.use(express.json({ limit: "2mb" }));

const projectDir = (id) => {
  if (!ID_RE.test(id)) throw Object.assign(new Error("invalid project id"), { status: 400 });
  return path.join(PROJECTS, id);
};
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const mtime = (f) => (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0);

// ------------------------------------------------------------- jobs (pipeline runs)
const jobs = new Map();
let jobSeq = 0;

const startJob = (kind, projectId, args) => {
  const id = `job${++jobSeq}`;
  const job = { id, kind, projectId, status: "running", pct: 0, step: "start", msg: "", log: [], listeners: new Set(), result: null };
  jobs.set(id, job);
  const child = spawn(process.execPath, [path.join(ROOT, "pipeline", "studio.mjs"), ...args], { cwd: ROOT, env: process.env });
  const emit = (ev) => job.listeners.forEach((res) => res.write(`data: ${JSON.stringify(ev)}\n\n`));
  const onLine = (line) => {
    if (!line.trim()) return;
    if (line.startsWith("PROGRESS ")) {
      try {
        Object.assign(job, JSON.parse(line.slice(9)));
        emit({ type: "progress", pct: job.pct, step: job.step, msg: job.msg });
      } catch {}
      return;
    }
    if (line.startsWith("PROJECT ")) job.result = line.slice(8).trim();
    job.log.push(line);
    if (job.log.length > 400) job.log.shift();
    emit({ type: "log", line });
  };
  let buf = "";
  const feed = (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n|\r/);
    buf = lines.pop();
    lines.forEach(onLine);
  };
  child.stdout.on("data", feed);
  child.stderr.on("data", feed);
  child.on("close", (code) => {
    if (buf) onLine(buf);
    job.status = code === 0 ? "done" : "error";
    if (code === 0) job.pct = 100;
    emit({ type: "end", status: job.status, result: job.result });
    job.listeners.forEach((res) => res.end());
    job.listeners.clear();
  });
  job.child = child;
  return job;
};

app.get("/api/jobs/:id/events", (req, res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).end();
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  res.write(`data: ${JSON.stringify({ type: "snapshot", pct: job.pct, step: job.step, msg: job.msg, log: job.log.slice(-60), status: job.status, result: job.result })}\n\n`);
  if (job.status !== "running") return res.end();
  job.listeners.add(res);
  req.on("close", () => job.listeners.delete(res));
});

app.post("/api/jobs/:id/cancel", (req, res) => {
  const job = jobs.get(req.params.id);
  if (job?.status === "running") job.child.kill();
  res.json({ ok: true });
});

// ------------------------------------------------------------- projects
app.get("/api/projects", (_req, res) => {
  fs.mkdirSync(PROJECTS, { recursive: true });
  const list = fs
    .readdirSync(PROJECTS)
    .filter((d) => fs.existsSync(path.join(PROJECTS, d, "project.json")))
    .map((id) => {
      const p = readJson(path.join(PROJECTS, id, "project.json"));
      return { id, title: p.title, style: p.style, accent: p.brand?.accent, updated: mtime(path.join(PROJECTS, id, "project.json")) };
    })
    .sort((a, b) => b.updated - a.updated);
  res.json(list);
});

app.get("/api/projects/:id", (req, res) => {
  const dir = projectDir(req.params.id);
  const specFile = path.join(dir, "project.json");
  if (!fs.existsSync(specFile)) return res.status(404).json({ error: "not found" });
  const resolvedFile = path.join(dir, "resolved.json");
  const resolved = fs.existsSync(resolvedFile) ? readJson(resolvedFile) : null;
  const exportDir = path.join(EXPORTS, req.params.id);
  const exports = fs.existsSync(exportDir) ? fs.readdirSync(exportDir).filter((f) => /\.(mp4|jpg)$/.test(f)).map((f) => `/exports/${req.params.id}/${f}`) : [];
  const report = fs.existsSync(path.join(exportDir, "report.json")) ? readJson(path.join(exportDir, "report.json")) : null;
  res.json({ spec: readJson(specFile), resolved, stale: !resolved || mtime(specFile) > mtime(resolvedFile), exports, report });
});

app.put("/api/projects/:id", (req, res) => {
  const dir = projectDir(req.params.id);
  const spec = req.body;
  if (!spec || !Array.isArray(spec.scenes)) return res.status(400).json({ error: "invalid spec" });
  spec.id = req.params.id;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "project.json"), JSON.stringify(spec, null, 2));
  res.json({ ok: true });
});

app.post("/api/projects", (req, res) => {
  const { description, style, formats, brand, product, accent, id, useClaude = true } = req.body || {};
  if (!description || typeof description !== "string") return res.status(400).json({ error: "description required" });
  const args = ["new", description];
  if (style) args.push("--style", String(style));
  if (formats?.length) args.push("--formats", formats.join(","));
  if (brand) args.push("--brand", String(brand));
  if (product) args.push("--product", String(product));
  if (accent && /^#[0-9a-f]{6}$/i.test(accent)) args.push("--accent", accent);
  if (id && ID_RE.test(id)) args.push("--id", id);
  if (!useClaude) args.push("--template");
  res.json({ job: startJob("new", null, args).id });
});

app.post("/api/projects/:id/build", (req, res) => {
  projectDir(req.params.id);
  const running = [...jobs.values()].find((j) => j.kind === "build" && j.status === "running");
  if (running) return res.status(409).json({ error: "a render is already running", job: running.id });
  const { formats, profile = "auto", audioOnly } = req.body || {};
  const args = ["build", req.params.id, "--profile", profile];
  if (formats?.length) args.push("--formats", formats.join(","));
  if (audioOnly) args.push("--audio-only");
  res.json({ job: startJob("build", req.params.id, args).id });
});

// ------------------------------------------------------------- uploads (images, video, music)
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const dir = path.join(PUBLIC, "uploads", projectDir(req.params.id).split(path.sep).pop());
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req, file, cb) => cb(null, file.originalname.normalize("NFD").replace(/[^\w.-]+/g, "_").slice(-80)),
  }),
  limits: { fileSize: 2 * 1024 ** 3 },
  fileFilter: (_req, file, cb) => cb(null, /^(image|video|audio)\//.test(file.mimetype)),
});

app.post("/api/projects/:id/assets", upload.array("files", 20), (req, res) => {
  res.json({ files: (req.files || []).map((f) => `uploads/${req.params.id}/${f.filename}`) });
});

app.get("/api/projects/:id/assets", (req, res) => {
  const dir = path.join(PUBLIC, "uploads", projectDir(req.params.id).split(path.sep).pop());
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => `uploads/${req.params.id}/${f}`) : [];
  res.json({ files });
});

// ------------------------------------------------------------- static
app.use("/exports", express.static(EXPORTS));
app.use(express.static(PUBLIC)); // staticFile() paths used by the compositions
const DIST = path.join(ROOT, "ui", "dist");
app.use(express.static(DIST));
app.get(/^\/(?!api\/).*/, (_req, res) =>
  fs.existsSync(path.join(DIST, "index.html")) ? res.sendFile(path.join(DIST, "index.html")) : res.status(503).send("Run `npm run ui:build` first."),
);

app.use((err, _req, res, _next) => res.status(err.status || 500).json({ error: err.message }));

app.listen(PORT, "127.0.0.1", () => console.log(`Claude Creative Studio → http://localhost:${PORT}`));
