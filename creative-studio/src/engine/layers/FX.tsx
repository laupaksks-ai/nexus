import React from "react";
import { AbsoluteFill, interpolate, random, useCurrentFrame, useVideoConfig } from "remotion";
import type { StylePreset } from "../../styles/presets";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Deep background: base colour plus a breathing accent glow behind the product. */
export const Background: React.FC<{ style: StylePreset; glow: number }> = ({ style, glow }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const breathe = 0.85 + Math.sin((frame / fps) * 1.3) * 0.15;
  return (
    <AbsoluteFill style={{ background: style.palette.bg }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(60% 42% at 50% 52%, ${style.palette.accent}${Math.round(
            Math.min(255, 70 * glow * breathe * style.bloom),
          )
            .toString(16)
            .padStart(2, "0")} 0%, transparent 70%)`,
        }}
      />
      <AbsoluteFill style={{ background: `radial-gradient(120% 80% at 50% 120%, ${style.palette.bg2} 0%, transparent 60%)` }} />
    </AbsoluteFill>
  );
};

/** Perspective floor grid that scrolls toward camera (tech styles). */
export const TechGrid: React.FC<{ color: string; opacity: number }> = ({ color, opacity }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const lines = 14;
  const offset = (frame % 30) / 30;
  return (
    <AbsoluteFill style={{ perspective: height * 0.9, overflow: "hidden", opacity }}>
      <div
        style={{
          position: "absolute",
          left: -width,
          width: width * 3,
          top: height * 0.62,
          height: height * 1.2,
          transformOrigin: "50% 0%",
          rotate: "x 72deg",
          backgroundImage: `linear-gradient(${color} 1.5px, transparent 1.5px), linear-gradient(90deg, ${color} 1.5px, transparent 1.5px)`,
          backgroundSize: `${width / lines}px ${width / lines}px`,
          backgroundPosition: `0px ${offset * (width / lines)}px`,
          maskImage: "linear-gradient(to bottom, rgba(0,0,0,0.9), transparent 70%)",
        }}
      />
    </AbsoluteFill>
  );
};

/** Floating dust motes catching the light. Deterministic per seed. */
export const Particles: React.FC<{ count: number; color: string }> = ({ count, color }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  if (count <= 0) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {new Array(count).fill(0).map((_, i) => {
        const x0 = random(`px${i}`) * width;
        const y0 = random(`py${i}`) * height;
        const speed = 8 + random(`ps${i}`) * 30;
        const size = 1.5 + random(`pz${i}`) * 3.5 * (width / 1080);
        const tw = 0.3 + 0.7 * Math.abs(Math.sin(frame / fps * (0.6 + random(`pt${i}`)) + i));
        const y = (((y0 - (frame / fps) * speed * (height / 1080)) % height) + height) % height;
        const x = x0 + Math.sin(frame / fps * 0.5 + i) * 18;
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: "50%",
              background: i % 4 === 0 ? "#ffffff" : color,
              opacity: 0.55 * tw,
              boxShadow: `0 0 ${size * 3}px ${i % 4 === 0 ? "#ffffff" : color}`,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};

/** Horizontal scanning beam with an anamorphic streak. progress 0..1 sweeps top->bottom. */
export const ScanBeam: React.FC<{ progress: number; color: string; strength?: number }> = ({ progress, color, strength = 1 }) => {
  const { height } = useVideoConfig();
  if (progress <= 0 || progress >= 1) return null;
  const y = interpolate(progress, [0, 1], [-0.05 * height, 1.05 * height]);
  const a = Math.sin(progress * Math.PI) * strength;
  return (
    <AbsoluteFill style={{ mixBlendMode: "screen", pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: y - height * 0.08, height: height * 0.16, background: `linear-gradient(to bottom, transparent, ${color}55, transparent)`, opacity: a }} />
      <div style={{ position: "absolute", left: 0, right: 0, top: y - 1.5, height: 3, background: "#fff", boxShadow: `0 0 18px 4px ${color}, 0 0 60px 10px ${color}`, opacity: a }} />
    </AbsoluteFill>
  );
};

/** Anamorphic lens flare: a long horizontal streak plus a hot core. */
export const AnamorphicFlare: React.FC<{ x: number; y: number; intensity: number; color: string }> = ({ x, y, intensity, color }) => {
  const { width, height } = useVideoConfig();
  if (intensity <= 0.01) return null;
  return (
    <AbsoluteFill style={{ mixBlendMode: "screen", pointerEvents: "none", opacity: Math.min(1, intensity) }}>
      <div style={{ position: "absolute", left: x * width - width, top: y * height - height * 0.004, width: width * 2, height: height * 0.008, background: `linear-gradient(90deg, transparent, ${color}aa 40%, #fff 50%, ${color}aa 60%, transparent)`, filter: `blur(${2 * (width / 1080)}px)` }} />
      <div style={{ position: "absolute", left: x * width - width * 0.18, top: y * height - width * 0.18, width: width * 0.36, height: width * 0.36, borderRadius: "50%", background: `radial-gradient(circle, #ffffffcc 0%, ${color}66 18%, transparent 60%)` }} />
    </AbsoluteFill>
  );
};

/** Thin telemetry HUD: rotating rings, ticks and readouts around the subject. */
export const HUD: React.FC<{ style: StylePreset; opacity: number; cx?: number; cy?: number; label?: string }> = ({ style, opacity, cx = 0.5, cy = 0.52, label }) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  if (opacity <= 0.01) return null;
  const r = Math.min(width, height) * 0.42;
  const t = frame / fps;
  const acc = style.palette.accent;
  const ticks = new Array(60).fill(0);
  return (
    <AbsoluteFill style={{ opacity, pointerEvents: "none" }}>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <g transform={`translate(${cx * width} ${cy * height})`}>
          <circle r={r} fill="none" stroke="#ffffff" strokeOpacity={0.12} strokeWidth={1.5} />
          <g transform={`rotate(${t * 12})`}>
            <circle r={r * 0.94} fill="none" stroke={acc} strokeOpacity={0.6} strokeWidth={2} strokeDasharray={`${r * 0.6} ${r * 0.25} ${r * 0.08} ${r * 0.4}`} />
          </g>
          <g transform={`rotate(${-t * 20})`}>
            <circle r={r * 1.06} fill="none" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={1} strokeDasharray="2 10" />
          </g>
          {ticks.map((_, i) => {
            const a = (i / ticks.length) * Math.PI * 2 + t * 0.2;
            const long = i % 5 === 0;
            const r1 = r * (long ? 1.1 : 1.12);
            const r2 = r * 1.15;
            return <line key={i} x1={Math.cos(a) * r1} y1={Math.sin(a) * r1} x2={Math.cos(a) * r2} y2={Math.sin(a) * r2} stroke={long ? acc : "#ffffff"} strokeOpacity={long ? 0.8 : 0.3} strokeWidth={long ? 2 : 1} />;
          })}
        </g>
      </svg>
      <div style={{ position: "absolute", left: width * 0.07, top: height * (width > height ? 0.07 : 0.5), fontFamily: style.fonts.mono, fontSize: 18 * (Math.min(width, height) / 1080), color: "#fff", opacity: 0.6, letterSpacing: "0.12em", lineHeight: 1.6 }}>
        <div style={{ color: acc }}>● REC</div>
        <div>{`T+${(t).toFixed(2).padStart(5, "0")}`}</div>
        <div>{label ?? "SYS.NOMINAL"}</div>
      </div>
      <div style={{ position: "absolute", right: width * 0.07, top: height * (width > height ? 0.07 : 0.5), textAlign: "right", fontFamily: style.fonts.mono, fontSize: 18 * (Math.min(width, height) / 1080), color: "#fff", opacity: 0.6, letterSpacing: "0.12em", lineHeight: 1.6 }}>
        <div>{`LUX ${(820 + Math.round(Math.sin(t * 2) * 40)).toString()}`}</div>
        <div>{`ISO ${100 + (Math.floor(t * 4) % 4) * 50}`}</div>
        <div style={{ color: acc }}>{`${Math.round(60 + 60 * Math.abs(Math.sin(t)))} HZ`}</div>
      </div>
    </AbsoluteFill>
  );
};

export const Scanlines: React.FC<{ opacity: number }> = ({ opacity }) => {
  const { width } = useVideoConfig();
  const s = Math.max(2, Math.round(3 * (width / 1080)));
  return (
    <AbsoluteFill
      style={{
        pointerEvents: "none",
        opacity,
        backgroundImage: `repeating-linear-gradient(to bottom, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 1px, transparent 1px, transparent ${s}px)`,
        mixBlendMode: "overlay",
      }}
    />
  );
};

/** Animated film grain (SVG turbulence, new seed every frame). */
export const Grain: React.FC<{ amount: number }> = ({ amount }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  if (amount <= 0) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "overlay", opacity: 0.35 * amount }}>
      <svg width={width} height={height}>
        <filter id={`grain-${frame}`}>
          <feTurbulence type="fractalNoise" baseFrequency={0.9 * (1080 / width)} numOctaves={2} seed={frame % 97} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#grain-${frame})`} />
      </svg>
    </AbsoluteFill>
  );
};

export const Vignette: React.FC<{ amount: number }> = ({ amount }) => (
  <AbsoluteFill style={{ pointerEvents: "none", background: `radial-gradient(ellipse at 50% 50%, transparent 45%, rgba(0,0,0,${0.85 * amount}) 100%)` }} />
);

export const Letterbox: React.FC<{ ratio?: number }> = ({ ratio = 2.39 }) => {
  const { width, height } = useVideoConfig();
  const bar = Math.max(0, (height - width / ratio) / 2);
  if (bar <= 0) return null;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: bar, background: "#000" }} />
      <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: bar, background: "#000" }} />
    </AbsoluteFill>
  );
};

export const ProgressBar: React.FC<{ color: string }> = ({ color }) => {
  const frame = useCurrentFrame();
  const { durationInFrames, width, height } = useVideoConfig();
  return (
    <div style={{ position: "absolute", left: 0, top: 0, height: Math.max(6, height * 0.004), width: interpolate(frame, [0, durationInFrames - 1], [0, width], clamp), background: color }} />
  );
};
