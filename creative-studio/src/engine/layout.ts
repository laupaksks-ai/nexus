import { FORMATS } from "../formats";
import type { FormatId } from "../types";

// Where things live in each aspect ratio. The phone and the type never fight:
// 9:16 stacks (type top, phone centre, captions low), 16:9 splits (type left,
// phone right), 1:1 stacks tighter.

export interface Layout {
  /** World-space camera offset: positive x moves the phone left on screen. */
  camOffset: [number, number];
  /** Dolly multiplier for wide shots (bigger = phone smaller). */
  fit: number;
  text: { x: number; y: number; w: number; align: "left" | "center" };
  stat: { x: number; y: number; align: "left" | "center" };
  end: { y: number };
  captionY: number;
  u: number; // 1 type unit in px (1080-wide reference)
}

export const layoutFor = (format: FormatId): Layout => {
  const f = FORMATS[format];
  const u = (Math.min(f.width, f.height * 0.5625 * 1.0) / 1080) * f.typeScale;
  switch (format) {
    case "16x9":
      return {
        camOffset: [-0.95, 0],
        fit: 1.05,
        text: { x: 0.08, y: 0.3, w: 0.44, align: "left" },
        stat: { x: 0.08, y: 0.27, align: "left" },
        end: { y: 0.42 },
        captionY: f.captionY,
        u: (f.width / 1920) * 1.55,
      };
    case "1x1":
      return {
        camOffset: [0, 0.14],
        fit: 1.42,
        text: { x: 0.08, y: 0.08, w: 0.84, align: "center" },
        stat: { x: 0.5, y: 0.08, align: "center" },
        end: { y: 0.66 },
        captionY: f.captionY,
        u: (f.width / 1080) * 0.86,
      };
    case "9x16":
    default:
      return {
        camOffset: [0, 0.16],
        fit: 1.22,
        text: { x: 0.08, y: 0.1, w: 0.84, align: "center" },
        stat: { x: 0.5, y: 0.1, align: "center" },
        end: { y: 0.7 },
        captionY: f.captionY,
        u: Math.max(u, f.width / 1080),
      };
  }
};
