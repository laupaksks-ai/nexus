import type { StyleId, TransitionId } from "../types";

// Each style is a complete art direction, not a colour swap: type system,
// motion curve and pace, light/grade, effects vocabulary and caption treatment.

export interface StylePreset {
  id: StyleId;
  name: string;
  description: string;
  fonts: { display: string; body: string; mono: string };
  displayWeight: number;
  displayCase: "upper" | "none";
  tracking: number; // em, for display type
  palette: { bg: string; bg2: string; text: string; muted: string; accent: string; secondary: string };
  /** Bezier for entrances: [x1, y1, x2, y2]. */
  ease: [number, number, number, number];
  /** 0.6 = slow and stately, 1.6 = punchy. Scales entrance durations. */
  energy: number;
  grain: number; // 0..1
  vignette: number; // 0..1
  letterbox: boolean; // cinematic bars on 16:9
  bloom: number; // strength of light glows
  hud: boolean; // tech HUD rings and ticks
  scanlines: boolean;
  particles: number; // count of floating dust motes
  shake: number; // camera shake on hits, px at 1080 wide
  transitions: TransitionId[]; // vocabulary, used in order when a scene does not choose one
  captions: "karaoke-pop" | "elegant" | "mono-tag" | "bold-block" | "minimal";
  titleMotion: "mask-rise" | "tracking-in" | "blur-in" | "slam" | "type-on";
}

export const STYLES: Record<StyleId, StylePreset> = {
  "cinematic-premium": {
    id: "cinematic-premium",
    name: "Cinematic Premium",
    description: "Anamorphic light, slow push-ins, film grain, serif display, gold-warm whites.",
    fonts: { display: "Cormorant Garamond", body: "Inter", mono: "JetBrains Mono" },
    displayWeight: 600,
    displayCase: "none",
    tracking: 0.01,
    palette: { bg: "#050505", bg2: "#14100c", text: "#f5efe6", muted: "#a59c8f", accent: "#d9b26f", secondary: "#ffffff" },
    ease: [0.16, 1, 0.3, 1],
    energy: 0.75,
    grain: 0.55,
    vignette: 0.7,
    letterbox: true,
    bloom: 0.8,
    hud: false,
    scanlines: false,
    particles: 40,
    shake: 0,
    transitions: ["light-leak", "fade", "flash"],
    captions: "elegant",
    titleMotion: "blur-in",
  },
  "futuristic-tech": {
    id: "futuristic-tech",
    name: "Futuristic Technology",
    description: "Black void, red/white key light, HUD telemetry, scan beams, glitch cuts, grotesk + mono.",
    fonts: { display: "Space Grotesk", body: "Space Grotesk", mono: "JetBrains Mono" },
    displayWeight: 700,
    displayCase: "upper",
    tracking: 0.04,
    palette: { bg: "#000000", bg2: "#0b0204", text: "#ffffff", muted: "#9a9aa2", accent: "#ff1a2d", secondary: "#ffffff" },
    ease: [0.22, 1, 0.36, 1],
    energy: 1.15,
    grain: 0.3,
    vignette: 0.6,
    letterbox: false,
    bloom: 1,
    hud: true,
    scanlines: true,
    particles: 70,
    shake: 10,
    transitions: ["flash", "glitch", "whip", "wipe"],
    captions: "mono-tag",
    titleMotion: "tracking-in",
  },
  "minimalist-luxury": {
    id: "minimalist-luxury",
    name: "Minimalist Luxury",
    description: "Ivory on deep black, hairline rules, generous negative space, slow fades, Bodoni.",
    fonts: { display: "Bodoni Moda", body: "Inter", mono: "Inter" },
    displayWeight: 500,
    displayCase: "none",
    tracking: 0.02,
    palette: { bg: "#0a0a0a", bg2: "#121110", text: "#f3efe8", muted: "#8d877e", accent: "#c8b48a", secondary: "#f3efe8" },
    ease: [0.45, 0, 0.15, 1],
    energy: 0.6,
    grain: 0.2,
    vignette: 0.45,
    letterbox: false,
    bloom: 0.4,
    hud: false,
    scanlines: false,
    particles: 0,
    shake: 0,
    transitions: ["fade", "fade", "light-leak"],
    captions: "minimal",
    titleMotion: "mask-rise",
  },
  "realistic-3d": {
    id: "realistic-3d",
    name: "Realistic 3D",
    description: "Studio product lighting, physically based materials, Blender Cycles hero shots, restrained type.",
    fonts: { display: "Inter", body: "Inter", mono: "JetBrains Mono" },
    displayWeight: 600,
    displayCase: "none",
    tracking: -0.02,
    palette: { bg: "#08090b", bg2: "#16181c", text: "#f4f5f7", muted: "#8e939b", accent: "#4da3ff", secondary: "#ffffff" },
    ease: [0.25, 1, 0.5, 1],
    energy: 0.85,
    grain: 0.12,
    vignette: 0.5,
    letterbox: false,
    bloom: 0.5,
    hud: false,
    scanlines: false,
    particles: 0,
    shake: 0,
    transitions: ["fade", "light-leak", "whip"],
    captions: "minimal",
    titleMotion: "mask-rise",
  },
  "high-energy": {
    id: "high-energy",
    name: "High Energy",
    description: "Fast cuts on the beat, whip pans, camera shake, condensed slam type, strobe accents.",
    fonts: { display: "Anton", body: "Inter", mono: "JetBrains Mono" },
    displayWeight: 400,
    displayCase: "upper",
    tracking: 0.01,
    palette: { bg: "#050505", bg2: "#1a0406", text: "#ffffff", muted: "#bdbdbd", accent: "#ff2a1a", secondary: "#ffe500" },
    ease: [0.34, 1.56, 0.64, 1],
    energy: 1.6,
    grain: 0.25,
    vignette: 0.55,
    letterbox: false,
    bloom: 1,
    hud: false,
    scanlines: false,
    particles: 50,
    shake: 18,
    transitions: ["whip", "flash", "glitch", "wipe"],
    captions: "bold-block",
    titleMotion: "slam",
  },
  "social-viral": {
    id: "social-viral",
    name: "Social Media Viral",
    description: "Hook in the first second, word-by-word pop captions, punch-in zooms, progress bar, loopable end.",
    fonts: { display: "Archivo Black", body: "Inter", mono: "JetBrains Mono" },
    displayWeight: 400,
    displayCase: "upper",
    tracking: 0,
    palette: { bg: "#000000", bg2: "#111111", text: "#ffffff", muted: "#cccccc", accent: "#ff1a2d", secondary: "#ffd400" },
    ease: [0.34, 1.4, 0.64, 1],
    energy: 1.4,
    grain: 0.1,
    vignette: 0.35,
    letterbox: false,
    bloom: 0.8,
    hud: false,
    scanlines: false,
    particles: 30,
    shake: 12,
    transitions: ["whip", "flash", "wipe"],
    captions: "karaoke-pop",
    titleMotion: "slam",
  },
};

export const resolveStyle = (id: StyleId, brand?: { accent?: string; secondary?: string }): StylePreset => {
  const base = STYLES[id] ?? STYLES["futuristic-tech"];
  return {
    ...base,
    palette: {
      ...base.palette,
      accent: brand?.accent || base.palette.accent,
      secondary: brand?.secondary || base.palette.secondary,
    },
  };
};
