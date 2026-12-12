import type { CameraShot } from "../../types";

// Cinematic camera shots for the product. Each shot maps scene progress t (0..1)
// to a full pose: phone transform, camera path, lens, light levels and screen state.

export interface ShotPose {
  phonePos: [number, number, number];
  phoneRot: [number, number, number]; // euler XYZ, radians
  camPos: [number, number, number];
  camTarget: [number, number, number];
  fov: number; // vertical, degrees
  screen: number; // 0 = off, 1 = fully lit
  light: { key: number; rim: number; strip: number; sweep: number; sweepX: number };
  focusBlur: number; // px of rack-focus blur applied to the 3D layer
}

const PI = Math.PI;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const smooth = (a: number, b: number, t: number) => {
  const x = clamp01((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};

// Camera island centre seen from the back (phone rotated by PI on Y).
const ISLAND: [number, number, number] = [-0.17, 0.59, -0.08];

export const shotPose = (shot: CameraShot, rawT: number): ShotPose => {
  const t = clamp01(rawT);
  const e = easeInOut(t);
  switch (shot) {
    case "silhouette-rise":
      return {
        phonePos: lerp3([0, -0.42, 0], [0, 0.02, 0], easeOut(t)),
        phoneRot: [lerp(0.18, 0.06, e), PI + lerp(0.55, 0.3, e), lerp(-0.12, -0.04, e)],
        camPos: lerp3([0.25, -0.15, 5.2], [0.05, 0.05, 4.4], e),
        camTarget: [0, 0, 0],
        fov: 30,
        screen: 0,
        light: { key: smooth(0.35, 1, t) * 0.6, rim: smooth(0, 0.4, t) * 1.4, strip: smooth(0.55, 1, t) * 0.5, sweep: smooth(0.2, 0.6, t) * (1 - smooth(0.75, 1, t)), sweepX: lerp(-2.5, 2.5, t) },
        focusBlur: (1 - smooth(0, 0.5, t)) * 6,
      };
    case "orbit-reveal":
      return {
        phonePos: [0, 0.02, 0],
        phoneRot: [lerp(0.06, 0.04, e), PI + 0.3 + lerp(0, PI - 0.55, e), lerp(-0.04, 0.02, e)],
        camPos: lerp3([0.1, 0.05, 4.5], [-0.15, 0.08, 4.0], e),
        camTarget: [0, 0.02, 0],
        fov: 30,
        screen: smooth(0.55, 0.85, t),
        light: { key: 0.7, rim: 1.2, strip: 0.9, sweep: smooth(0.4, 0.7, t) * (1 - smooth(0.7, 1, t)), sweepX: lerp(2.2, -2.2, t) },
        focusBlur: 0,
      };
    case "screen-push":
      return {
        phonePos: [0, 0, 0],
        phoneRot: [lerp(-0.1, 0.02, e), lerp(-0.32, -0.12, e), lerp(0.03, 0, e)],
        camPos: lerp3([0.35, 0.1, 3.7], [0.12, 0.28, 2.35], e),
        camTarget: lerp3([0, 0.05, 0], [0, 0.32, 0], e),
        fov: 30,
        screen: 1,
        light: { key: 0.55, rim: 1, strip: 1, sweep: 0, sweepX: 0 },
        focusBlur: 0,
      };
    case "macro-lens":
      return {
        phonePos: [0, 0, 0],
        phoneRot: [0.05, PI + lerp(0.38, 0.22, e), lerp(-0.05, 0.02, e)],
        camPos: lerp3([ISLAND[0] + 0.55, ISLAND[1] - 0.2, -0.08 + 1.55], [ISLAND[0] + 0.18, ISLAND[1] - 0.05, -0.08 + 0.95], e),
        camTarget: ISLAND,
        fov: 28,
        screen: 0,
        light: { key: 1, rim: 1.4, strip: 1.1, sweep: smooth(0.3, 0.55, t) * (1 - smooth(0.55, 0.85, t)), sweepX: lerp(-1.2, 1.2, t) },
        focusBlur: Math.max(0, 7 * (1 - smooth(0, 0.35, t))),
      };
    case "spin-energy": {
      const spin = easeInOut(t) * PI * 2;
      return {
        phonePos: [0, lerp(-0.05, 0.03, e), 0],
        phoneRot: [lerp(0.2, 0.05, e), spin - 0.25, lerp(-0.25, 0.08, e)],
        camPos: lerp3([0, 0, 5.0], [0, 0.05, 4.2], e),
        camTarget: [0, 0, 0],
        fov: 31,
        screen: 1,
        light: { key: 0.4, rim: 1.3, strip: 1, sweep: 0.6, sweepX: Math.sin(t * PI * 2) * 2 },
        focusBlur: 0,
      };
    }
    case "hero-back":
      return {
        phonePos: [0, 0.18, 0],
        phoneRot: [0.08, PI - lerp(0.62, 0.42, e), lerp(-0.1, -0.06, e)],
        camPos: lerp3([0, 0.1, 4.6], [0, 0.12, 4.25], e),
        camTarget: [0, 0.05, 0],
        fov: 30,
        screen: 0,
        light: { key: 0.3, rim: 1.3, strip: 1.0, sweep: 0, sweepX: 0 },
        focusBlur: 0,
      };
    case "hero-front":
    default:
      return {
        phonePos: [0, 0.2, 0],
        phoneRot: [0.06, lerp(-0.42, -0.2, e), lerp(0.04, 0.01, e)],
        camPos: lerp3([0, 0.08, 4.7], [0, 0.12, 4.3], e),
        camTarget: [0, 0.06, 0],
        fov: 30,
        screen: 1,
        light: { key: 0.8, rim: 1.2, strip: 1, sweep: 0, sweepX: 0 },
        focusBlur: 0,
      };
  }
};
