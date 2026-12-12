import type { ProjectSpec, ResolvedProject } from "../../src/types";

export interface ProjectSummary { id: string; title: string; style: string; accent?: string; updated: number }
export interface Report { outputs: { file: string; video: string; duration: number; loudness?: { lufs: number; truePeak: number }; renderSeconds: number; encoder: string }[]; totalSeconds: number; profile: string }
export interface ProjectData { spec: ProjectSpec; resolved: ResolvedProject | null; stale: boolean; exports: string[]; report: Report | null }
export interface JobEvent { type: "snapshot" | "progress" | "log" | "end"; pct?: number; step?: string; msg?: string; line?: string; log?: string[]; status?: string; result?: string }

const json = async <T,>(r: Response): Promise<T> => {
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r.json();
};

export const api = {
  list: () => fetch("/api/projects").then((r) => json<ProjectSummary[]>(r)),
  get: (id: string) => fetch(`/api/projects/${id}`).then((r) => json<ProjectData>(r)),
  save: (id: string, spec: ProjectSpec) =>
    fetch(`/api/projects/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(spec) }).then((r) => json(r)),
  create: (body: Record<string, unknown>) =>
    fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => json<{ job: string }>(r)),
  build: (id: string, body: Record<string, unknown>) =>
    fetch(`/api/projects/${id}/build`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => json<{ job: string }>(r)),
  cancel: (job: string) => fetch(`/api/jobs/${job}/cancel`, { method: "POST" }),
  assets: (id: string) => fetch(`/api/projects/${id}/assets`).then((r) => json<{ files: string[] }>(r)),
  upload: (id: string, files: FileList | File[]) => {
    const fd = new FormData();
    [...files].forEach((f) => fd.append("files", f));
    return fetch(`/api/projects/${id}/assets`, { method: "POST", body: fd }).then((r) => json<{ files: string[] }>(r));
  },
  follow: (job: string, on: (e: JobEvent) => void) => {
    const es = new EventSource(`/api/jobs/${job}/events`);
    es.onmessage = (m) => {
      const e = JSON.parse(m.data) as JobEvent;
      on(e);
      if (e.type === "end" || (e.type === "snapshot" && e.status !== "running")) es.close();
    };
    return () => es.close();
  },
};
