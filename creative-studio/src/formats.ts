import type { FormatId } from "./types";

export interface FormatSpec {
  id: FormatId;
  label: string;
  width: number;
  height: number;
  /** Platform-safe area as fractions (top, right, bottom, left) to keep text clear of app UI. */
  safe: [number, number, number, number];
  /** Vertical position of captions (fraction of height, centre of the line). */
  captionY: number;
  /** Scale for type relative to a 1080px-wide frame. */
  typeScale: number;
  /** Camera distance multiplier so the phone fills each aspect nicely. */
  cameraFit: number;
}

export const FORMATS: Record<FormatId, FormatSpec> = {
  "9x16": {
    id: "9x16",
    label: "TikTok · Reels · Shorts (1080×1920)",
    width: 1080,
    height: 1920,
    safe: [0.09, 0.12, 0.2, 0.06],
    captionY: 0.7,
    typeScale: 1,
    cameraFit: 1,
  },
  "16x9": {
    id: "16x9",
    label: "YouTube (1920×1080)",
    width: 1920,
    height: 1080,
    safe: [0.07, 0.06, 0.1, 0.06],
    captionY: 0.885,
    typeScale: 0.92,
    cameraFit: 0.82,
  },
  "1x1": {
    id: "1x1",
    label: "Cuadrado (1080×1080)",
    width: 1080,
    height: 1080,
    safe: [0.07, 0.07, 0.1, 0.07],
    captionY: 0.85,
    typeScale: 0.82,
    cameraFit: 0.9,
  },
};
