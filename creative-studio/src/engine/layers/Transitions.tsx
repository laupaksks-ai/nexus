import { lightLeak } from "@remotion/effects/light-leak";
import React from "react";
import { AbsoluteFill, interpolate, random, Solid, useVideoConfig } from "remotion";
import type { StylePreset } from "../../styles/presets";
import type { TransitionId } from "../../types";

// Transitions are centred on a cut at frame `at`. They are overlays plus a
// transform on the content layer (punch, whip, jitter, chroma), so the 3D scene
// keeps rendering continuously underneath.

export const TRANSITION_WINDOW: Record<TransitionId, [number, number]> = {
  flash: [6, 10],
  glitch: [6, 6],
  "light-leak": [14, 16],
  whip: [7, 7],
  wipe: [9, 9],
  fade: [8, 8],
  cut: [0, 0],
};

export interface ContentFx {
  scale: number;
  x: number;
  blur: number;
  chroma: number;
  brightness: number;
}

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Transform for the content layer at `frame` given a cut at `at`. */
export const contentFx = (type: TransitionId, frame: number, at: number, width: number, shake: number): ContentFx => {
  const d = frame - at;
  const [pre, post] = TRANSITION_WINDOW[type];
  const fx: ContentFx = { scale: 1, x: 0, blur: 0, chroma: 0, brightness: 1 };
  if (d < -pre || d > post) return fx;
  const s = shake * (width / 1080);
  switch (type) {
    case "flash":
      fx.scale = 1 + interpolate(d, [-pre, 0, post], [0, 0.06, 0], clamp);
      fx.brightness = 1 + interpolate(d, [-pre, 0, post], [0, 1.5, 0], clamp);
      fx.x = (random(`sh${frame}`) - 0.5) * s * interpolate(Math.abs(d), [0, post], [1, 0], clamp);
      break;
    case "glitch":
      fx.x = (random(`gx${frame}`) - 0.5) * width * 0.05;
      fx.chroma = interpolate(Math.abs(d), [0, pre], [14, 0], clamp) * (width / 1080);
      break;
    case "whip":
      fx.x = interpolate(d, [-pre, 0, post], [0, -width * 0.35, 0], clamp) * (d < 0 ? 1 : -1);
      fx.blur = interpolate(Math.abs(d), [0, pre], [26, 0], clamp) * (width / 1080);
      break;
    case "wipe":
      fx.scale = 1 + interpolate(d, [-pre, 0, post], [0, 0.03, 0], clamp);
      break;
    case "fade":
      fx.brightness = interpolate(Math.abs(d), [0, pre], [0, 1], clamp);
      break;
    case "light-leak":
      fx.scale = 1 + interpolate(d, [-pre, post], [0.02, 0], clamp);
      break;
  }
  return fx;
};

export const TransitionOverlay: React.FC<{ type: TransitionId; frame: number; at: number; style: StylePreset; seed: number }> = ({ type, frame, at, style, seed }) => {
  const { width, height } = useVideoConfig();
  const d = frame - at;
  const [pre, post] = TRANSITION_WINDOW[type];
  if (d < -pre || d > post) return null;
  const acc = style.palette.accent;
  switch (type) {
    case "flash": {
      const a = interpolate(d, [-pre, -1, 0, post], [0, 0.6, 1, 0], clamp);
      return (
        <AbsoluteFill style={{ mixBlendMode: "screen", pointerEvents: "none" }}>
          <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 50%, #ffffff ${a * 40}%, ${acc} ${20 + a * 50}%, transparent 100%)`, opacity: a }} />
        </AbsoluteFill>
      );
    }
    case "glitch": {
      const bands = 9;
      return (
        <AbsoluteFill style={{ pointerEvents: "none" }}>
          {new Array(bands).fill(0).map((_, i) => {
            const on = random(`gb${frame}-${i}`) > 0.45;
            if (!on) return null;
            const y = random(`gy${frame}-${i}`) * height;
            const h = (0.004 + random(`gh${frame}-${i}`) * 0.05) * height;
            const x = (random(`gxx${frame}-${i}`) - 0.5) * width * 0.3;
            return <div key={i} style={{ position: "absolute", left: x, top: y, width, height: h, background: i % 3 === 0 ? "#ffffff" : acc, opacity: 0.18 + random(`go${frame}-${i}`) * 0.5, mixBlendMode: "screen" }} />;
          })}
        </AbsoluteFill>
      );
    }
    case "whip": {
      const a = interpolate(Math.abs(d), [0, pre], [1, 0], clamp);
      return (
        <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "screen", opacity: a }}>
          {new Array(14).fill(0).map((_, i) => (
            <div key={i} style={{ position: "absolute", left: 0, right: 0, top: random(`wy${seed}-${i}`) * height, height: 2 + random(`wh${seed}-${i}`) * 6, background: `linear-gradient(90deg, transparent, ${i % 2 ? acc : "#fff"}, transparent)`, opacity: 0.6 }} />
          ))}
        </AbsoluteFill>
      );
    }
    case "wipe": {
      const p = interpolate(d, [-pre, post], [0, 1], clamp);
      const x = interpolate(p, [0, 1], [-0.6, 1.6]) * width;
      return (
        <AbsoluteFill style={{ pointerEvents: "none" }}>
          <div style={{ position: "absolute", top: -height * 0.2, left: x - width * 0.5, width: width * 0.5, height: height * 1.4, background: `linear-gradient(90deg, transparent, ${acc}cc 40%, ${acc} 80%, #fff 98%, transparent)`, rotate: "14deg", mixBlendMode: "screen", opacity: Math.sin(p * Math.PI) }} />
        </AbsoluteFill>
      );
    }
    case "fade":
      return null;
    case "light-leak":
      return (
        <AbsoluteFill style={{ mixBlendMode: "screen", pointerEvents: "none" }}>
          <Solid width={width} height={height} color="black" effects={[lightLeak({ seed, hueShift: 0, progress: interpolate(d, [-pre, post], [0, 1], clamp) })]} />
        </AbsoluteFill>
      );
    default:
      return null;
  }
};
