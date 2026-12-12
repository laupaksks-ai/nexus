// Project spec: what Claude (or the web UI) writes from a plain description.
// The pipeline resolves it (voice, timing, captions, audio) into a ResolvedProject
// that the Remotion compositions render.

export type FormatId = "9x16" | "16x9" | "1x1";

export type StyleId =
  | "cinematic-premium"
  | "futuristic-tech"
  | "minimalist-luxury"
  | "realistic-3d"
  | "high-energy"
  | "social-viral";

export type SceneKind = "hook" | "reveal" | "feature" | "macro" | "energy" | "endcard" | "title" | "media";

export type CameraShot =
  | "silhouette-rise" // phone emerges from darkness, rim light only
  | "orbit-reveal" // half orbit from back to front, screen lights up
  | "screen-push" // slow push into the lit screen
  | "macro-lens" // macro on the camera island, rack focus
  | "spin-energy" // fast spin on the long axis
  | "hero-front" // centred front hero, slow drift
  | "hero-back" // three-quarter back hero
  | "none";

export type TransitionId = "flash" | "glitch" | "light-leak" | "whip" | "wipe" | "fade" | "cut";

export interface SceneSpec {
  id: string;
  kind: SceneKind;
  /** Minimum length in seconds; the pipeline extends it to fit the voice line. */
  duration: number;
  /** Voice-over line spoken during this scene (written out, e.g. numbers in words). */
  vo?: string;
  kicker?: string;
  title?: string;
  subtitle?: string;
  stat?: { value: string; label: string };
  camera?: CameraShot;
  transitionOut?: TransitionId;
  /** Use a Blender (Cycles) still for this scene instead of the realtime 3D. */
  blenderStill?: string;
  /** Imported footage or image (path under public/). */
  media?: { src: string; type: "image" | "video" };
}

export interface ProjectSpec {
  id: string;
  title: string;
  brand: { name: string; product?: string; accent: string; secondary: string; tagline?: string; cta?: string };
  style: StyleId;
  formats: FormatId[];
  fps: number;
  language: string;
  voice: { engine: "kokoro" | "elevenlabs" | "none"; voice: string; speed: number };
  music: { mode: "procedural" | "file" | "none"; bpm: number; mood: string; file?: string };
  captions: boolean;
  scenes: SceneSpec[];
}

export interface CaptionWord {
  text: string;
  start: number; // seconds
  end: number;
}

export interface ResolvedScene extends SceneSpec {
  from: number; // frame
  durationInFrames: number;
  voStart?: number; // seconds, absolute
  voEnd?: number;
}

export interface ResolvedProject extends Omit<ProjectSpec, "scenes"> {
  scenes: ResolvedScene[];
  durationInFrames: number;
  audio: { mix?: string; voice?: string; music?: string };
  words: CaptionWord[];
  hits: number[]; // seconds: musical impacts / transition points
}

export interface FilmProps {
  project: ResolvedProject;
  format: FormatId;
  [key: string]: unknown;
}
