// Default props for the Remotion Studio / Player before a project is built:
// an unresolved TecnoLau spec with estimated timing and no audio.
import spec from "../projects/tecnolau/project.json";
import type { ProjectSpec, ResolvedProject } from "./types";

export const resolveForPreview = (p: ProjectSpec): ResolvedProject => {
  let from = 0;
  const scenes = p.scenes.map((s) => {
    const durationInFrames = Math.round(s.duration * p.fps);
    const r = { ...s, from, durationInFrames };
    from += durationInFrames;
    return r;
  });
  return { ...p, scenes, durationInFrames: from, audio: {}, words: [], hits: scenes.slice(1).map((s) => s.from / p.fps) };
};

export const SAMPLE: ResolvedProject = resolveForPreview(spec as ProjectSpec);
