import { Easing, interpolate } from "remotion";
import { loadFont as loadMontserrat } from "@remotion/google-fonts/Montserrat";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadCaveat } from "@remotion/google-fonts/Caveat";

export const DISPLAY = loadMontserrat("normal", {
  weights: ["500", "700", "800", "900"],
  subsets: ["latin"],
}).fontFamily;
export const UI = loadInter("normal", {
  weights: ["400", "500", "600", "700", "800"],
  subsets: ["latin"],
}).fontFamily;
export const HAND = loadCaveat("normal", {
  weights: ["600", "700"],
  subsets: ["latin"],
}).fontFamily;

export const RED = "#FF1E2D";
export const RED_DEEP = "#9E0012";
export const WHITE = "#FFFFFF";
export const MUTED = "rgba(255,255,255,0.55)";
export const BG = "#050505";
export const PANEL = "#0D0D10";
export const PANEL_2 = "#15151A";
export const BORDER = "rgba(255,255,255,0.09)";

export const FPS = 30;

export const CLAMP = {
  extrapolateLeft: "clamp",
  extrapolateRight: "clamp",
} as const;

export const EASE_OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_IN_OUT = Easing.bezier(0.65, 0, 0.35, 1);
export const EASE_IN = Easing.bezier(0.7, 0, 0.84, 0);

/** 0→1 progress starting at `start` lasting `dur` frames. */
export const prog = (
  frame: number,
  start: number,
  dur: number,
  easing = EASE_OUT,
) => interpolate(frame, [start, start + dur], [0, 1], { ...CLAMP, easing });
