import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, random, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { continueRender, delayRender } from "remotion";

// Geist local (mismo paquete `geist` que usa la app), sin depender de Google Fonts.
export const FONT = "Geist";
export const MONO = "GeistMono";
const FACES: [string, string, string][] = [
  [FONT, "Geist-Light.woff2", "300"],
  [FONT, "Geist-Regular.woff2", "400"],
  [FONT, "Geist-Medium.woff2", "500"],
  [FONT, "Geist-SemiBold.woff2", "600"],
  [FONT, "Geist-Bold.woff2", "700"],
  [MONO, "GeistMono-Regular.woff2", "400"],
  [MONO, "GeistMono-Medium.woff2", "500"],
];
if (typeof document !== "undefined") {
  const handle = delayRender("Cargando Geist local");
  Promise.all(
    FACES.map(([family, file, weight]) => {
      const face = new FontFace(family, `url(${staticFile(`fonts/${file}`)}) format("woff2")`, { weight });
      document.fonts.add(face);
      return face.load();
    }),
  ).then(() => continueRender(handle), (e) => { console.error(e); continueRender(handle); });
}

export const C = {
  black: "#020409",
  night: "#06101f",
  navy: "#0a1830",
  graphite: "#141a22",
  emerald: "#2ee6a6",
  emeraldDeep: "#10b981",
  teal: "#19b3b0",
  text: "#eef4f8",
  muted: "#93a3b5",
  amber: "#f5b544",
  red: "#ff5a5f",
};

export const EASE = Easing.bezier(0.16, 1, 0.3, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Segundos -> frames */
export const useS = () => {
  const { fps } = useVideoConfig();
  return (s: number) => Math.round(s * fps);
};

/** Curva 0..1..0 con entrada y salida suaves. */
export function fadeInOut(frame: number, fps: number, inStart: number, inDur: number, outStart: number, outDur: number) {
  return interpolate(frame, [inStart * fps, (inStart + inDur) * fps, outStart * fps, (outStart + outDur) * fps], [0, 1, 1, 0], { ...clamp, easing: EASE });
}
export function ramp(frame: number, fps: number, start: number, dur: number, from = 0, to = 1, easing = EASE) {
  return interpolate(frame, [start * fps, (start + dur) * fps], [from, to], { ...clamp, easing });
}

/** Grano de película: 6 texturas de ruido rotando por frame. */
export const Grain: React.FC<{ opacity?: number }> = ({ opacity = 0.07 }) => {
  const frame = useCurrentFrame();
  const i = frame % 6;
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "overlay", opacity }}>
      <AbsoluteFill style={{ backgroundImage: `url(${staticFile(`fx/noise${i}.png`)})`, backgroundSize: "512px 512px", backgroundPosition: `${(i * 137) % 512}px ${(i * 251) % 512}px` }} />
    </AbsoluteFill>
  );
};

export const Vignette: React.FC<{ strength?: number }> = ({ strength = 0.75 }) => (
  <AbsoluteFill style={{ pointerEvents: "none", background: `radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(0,0,0,${strength}) 100%)` }} />
);

export const Letterbox: React.FC<{ amount?: number }> = ({ amount = 1 }) => {
  const h = 132 * amount; // 2.39:1 sobre 1920x1080
  return (
    <>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: h, background: "#000" }} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: h, background: "#000" }} />
    </>
  );
};

/** Partículas volumétricas deterministas. */
export const Particles: React.FC<{ count?: number; color?: string; seed?: string; speed?: number; size?: number; opacity?: number; converge?: { start: number; dur: number; x: number; y: number; reverse?: boolean } }> = ({
  count = 70, color = C.emerald, seed = "p", speed = 1, size = 1, opacity = 0.8, converge,
}) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const k0 = converge ? interpolate(frame, [converge.start * fps, (converge.start + converge.dur) * fps], [0, 1], { ...clamp, easing: converge.reverse ? EASE : EASE_IN_OUT }) : 0;
  const k = converge?.reverse ? 1 - k0 : k0;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {new Array(count).fill(0).map((_, i) => {
        const r = (n: number) => random(`${seed}-${i}-${n}`);
        const z = 0.3 + r(1) * 0.7;
        const x0 = r(2) * width;
        const y0 = r(3) * height;
        const vx = (r(4) - 0.5) * 0.6 * speed * z;
        const vy = (-0.25 - r(5) * 0.5) * speed * z;
        let x = (((x0 + vx * frame) % width) + width) % width;
        let y = (((y0 + vy * frame) % height) + height) % height;
        if (converge) {
          x = x + (converge.x - x) * k;
          y = y + (converge.y - y) * k;
        }
        const s = (2 + r(6) * 5) * z * size;
        const tw = 0.5 + 0.5 * Math.sin(frame / (10 + r(7) * 20) + r(8) * 6.28);
        return (
          <div key={i} style={{ position: "absolute", left: x, top: y, width: s, height: s, borderRadius: "50%", background: color, opacity: opacity * z * (0.35 + 0.65 * tw) * (1 - k * 0.3), boxShadow: `0 0 ${s * 3}px ${s}px ${color}`, filter: z < 0.5 ? "blur(1.5px)" : undefined }} />
        );
      })}
    </AbsoluteFill>
  );
};

/** Foto con movimiento de cámara lento (Ken Burns) y profundidad. */
export const KenBurns: React.FC<{ src: string; dur: number; from?: [number, number, number]; to?: [number, number, number]; blur?: number; brightness?: number; style?: React.CSSProperties }> = ({
  src, dur, from = [1.08, 0, 0], to = [1.18, -30, -10], blur = 0, brightness = 0.9, style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const p = interpolate(frame, [0, dur * fps], [0, 1], { ...clamp, easing: Easing.bezier(0.33, 0, 0.67, 1) });
  const s = from[0] + (to[0] - from[0]) * p;
  const x = from[1] + (to[1] - from[1]) * p;
  const y = from[2] + (to[2] - from[2]) * p;
  return (
    <AbsoluteFill style={{ overflow: "hidden", ...style }}>
      <Img src={staticFile(src)} style={{ width: "100%", height: "100%", objectFit: "cover", scale: String(s), translate: `${x}px ${y}px`, filter: `blur(${blur}px) brightness(${brightness}) contrast(1.06) saturate(0.92)` }} />
    </AbsoluteFill>
  );
};

/** Gradación de color cinematográfica: sombras azul noche, luces cálidas suaves. */
export const Grade: React.FC<{ tint?: string; opacity?: number }> = ({ tint = "rgba(6,22,48,0.35)", opacity = 1 }) => (
  <AbsoluteFill style={{ pointerEvents: "none", opacity, background: `linear-gradient(180deg, ${tint} 0%, rgba(0,0,0,0) 40%, rgba(0,0,0,0) 60%, ${tint} 100%)`, mixBlendMode: "multiply" }} />
);

/** Fuga de luz suave que cruza el cuadro. */
export const LightLeak: React.FC<{ color?: string; start?: number; dur?: number; opacity?: number }> = ({ color = "rgba(255,180,90,0.55)", start = 0, dur = 3, opacity = 0.6 }) => {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();
  const p = interpolate(frame, [start * fps, (start + dur) * fps], [-0.4, 1.4], clamp);
  const o = interpolate(p, [-0.4, 0.2, 0.8, 1.4], [0, opacity, opacity, 0], clamp);
  return (
    <AbsoluteFill style={{ pointerEvents: "none", mixBlendMode: "screen", opacity: o }}>
      <div style={{ position: "absolute", top: -200, left: p * width - 500, width: 900, height: 1500, rotate: "18deg", background: `radial-gradient(ellipse at center, ${color} 0%, rgba(0,0,0,0) 65%)`, filter: "blur(40px)" }} />
    </AbsoluteFill>
  );
};

/** Marca VETGUARD (el mismo escudo con pulso de la app). */
export const LogoMark: React.FC<{ size: number; dark?: boolean; idSuffix?: string }> = ({ size, dark = false, idSuffix = "a" }) => (
  <svg viewBox="0 0 32 32" width={size} height={size} style={{ display: "block", overflow: "visible" }}>
    <defs>
      <linearGradient id={`g-${idSuffix}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor={dark ? "#0b5c47" : "#3df0b0"} />
        <stop offset="1" stopColor={dark ? "#073b3f" : "#13a7a6"} />
      </linearGradient>
    </defs>
    <path d="M16 2.5 4.5 7v8.2c0 7 4.9 12.6 11.5 14.3 6.6-1.7 11.5-7.3 11.5-14.3V7L16 2.5Z" fill={`url(#g-${idSuffix})`} />
    {!dark ? <path d="M8.5 16.5h4l2-4.5 3 8 2-3.5h4" fill="none" stroke="#06101f" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" /> : null}
  </svg>
);

/** Teléfono con la app real: cabecera fija, contenido desplazable y barra inferior real. */
export const Phone: React.FC<{ screen: string; navFrom?: string; scrollFrom?: number; scrollTo?: number; scrollStart?: number; scrollDur?: number; height?: number; headerPx?: number; noChrome?: boolean; style?: React.CSSProperties; glow?: number }> = ({
  screen, navFrom, scrollFrom = 0, scrollTo = 0, scrollStart = 0, scrollDur = 2, height = 860, headerPx = 256, noChrome = false, style, glow = 0.5,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const W = (height * 430) / 932;
  const k = W / 1290; // escala de la captura 3x
  const sc = interpolate(frame, [scrollStart * fps, (scrollStart + scrollDur) * fps], [scrollFrom, scrollTo], { ...clamp, easing: EASE_IN_OUT });
  const navH = 210 * k;
  const bezel = 12;
  return (
    <div style={{ position: "relative", width: W + bezel * 2, height: height + bezel * 2, borderRadius: 64, background: "linear-gradient(145deg,#2a3340,#0b0f15 40%,#1b222c)", padding: bezel, boxShadow: `0 60px 120px rgba(0,0,0,0.65), 0 0 ${120 * glow}px rgba(46,230,166,${0.25 * glow}), inset 0 0 0 1.5px rgba(255,255,255,0.12)`, ...style }}>
      <div style={{ position: "relative", width: W, height, borderRadius: 52, overflow: "hidden", background: "#070b12" }}>
        <Img src={staticFile(`screens/${screen}.jpg`)} style={{ position: "absolute", left: 0, top: -sc * k, width: W }} />
        {!noChrome ? (
          <>
            <div style={{ position: "absolute", left: 0, top: 0, width: W, height: headerPx * k, overflow: "hidden" }}>
              <Img src={staticFile(`screens/${screen}.jpg`)} style={{ position: "absolute", left: 0, top: 0, width: W }} />
            </div>
            {navFrom ? (
              <div style={{ position: "absolute", left: 0, bottom: 0, width: W, height: navH, overflow: "hidden" }}>
                <Img src={staticFile(`screens/${navFrom}.jpg`)} style={{ position: "absolute", left: 0, bottom: 0, width: W }} />
              </div>
            ) : null}
          </>
        ) : null}
        {/* isla / cámara */}
        <div style={{ position: "absolute", top: 12, left: "50%", translate: "-50% 0", width: 110, height: 32, borderRadius: 20, background: "#000" }} />
        {/* reflejo del vidrio */}
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(115deg, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0) 35%)", pointerEvents: "none" }} />
      </div>
    </div>
  );
};

/** Ventana de navegador con la versión de escritorio real. */
export const Browser: React.FC<{ screen: string; width?: number; viewH?: number; scrollFrom?: number; scrollTo?: number; scrollStart?: number; scrollDur?: number; label?: string; style?: React.CSSProperties }> = ({
  screen, width = 1280, viewH = 1000, scrollFrom = 0, scrollTo = 0, scrollStart = 0, scrollDur = 2, label = "VETGUARD", style,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const k = width / 3200;
  const sc = interpolate(frame, [scrollStart * fps, (scrollStart + scrollDur) * fps], [scrollFrom, scrollTo], { ...clamp, easing: EASE_IN_OUT });
  return (
    <div style={{ width, borderRadius: 18, overflow: "hidden", background: "#0b1119", boxShadow: "0 80px 160px rgba(0,0,0,0.7), 0 0 0 1.5px rgba(255,255,255,0.09), 0 0 90px rgba(46,230,166,0.12)", ...style }}>
      <div style={{ height: 44, display: "flex", alignItems: "center", gap: 9, padding: "0 18px", background: "linear-gradient(#121a24,#0d141d)", borderBottom: "1px solid rgba(255,255,255,0.06)" }}>
        {["#ff5f57", "#febc2e", "#28c840"].map((c) => (
          <div key={c} style={{ width: 13, height: 13, borderRadius: 7, background: c, opacity: 0.85 }} />
        ))}
        <div style={{ marginLeft: 22, height: 26, flex: 1, maxWidth: 420, borderRadius: 8, background: "rgba(255,255,255,0.05)", display: "flex", alignItems: "center", gap: 8, padding: "0 12px", fontFamily: FONT, fontSize: 14, color: C.muted, letterSpacing: "0.04em" }}>
          <LogoMark size={14} idSuffix={`b-${screen}`} /> {label}
        </div>
      </div>
      <div style={{ position: "relative", width, height: viewH * 2 * k, overflow: "hidden" }}>
        <Img src={staticFile(`screens/${screen}.jpg`)} style={{ position: "absolute", left: 0, top: -sc * k, width }} />
      </div>
    </div>
  );
};

/** Subtítulos sincronizados con la narración. */
export const Subtitles: React.FC<{ cues: { start: number; end: number; text: string }[] }> = ({ cues }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const cue = cues.find((c) => t >= c.start - 0.1 && t <= c.end + 0.25);
  if (!cue) return null;
  const o = interpolate(t, [cue.start - 0.1, cue.start + 0.15, cue.end, cue.end + 0.25], [0, 1, 1, 0], clamp);
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: 150, pointerEvents: "none" }}>
      <div style={{ opacity: o, translate: `0 ${(1 - o) * 8}px`, maxWidth: 1380, textAlign: "center", fontFamily: FONT, fontWeight: 400, fontSize: 38, lineHeight: 1.35, color: "#f4f8fb", letterSpacing: "0.005em", textShadow: "0 2px 18px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.9)", padding: "8px 26px", borderRadius: 12, background: "linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(2,6,14,0.45) 15%, rgba(2,6,14,0.45) 85%, rgba(0,0,0,0) 100%)" }}>
        {cue.text}
      </div>
    </AbsoluteFill>
  );
};

/** Texto cinético: entrada por letras con desenfoque y apertura de tracking. */
export const KineticText: React.FC<{ text: string; start: number; size?: number; weight?: number; color?: string; tracking?: [number, number]; stagger?: number; style?: React.CSSProperties; out?: number }> = ({
  text, start, size = 96, weight = 600, color = C.text, tracking = [0.5, 0.18], stagger = 0.035, style, out,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const tr = interpolate(frame, [start * fps, (start + 1.6) * fps], tracking, { ...clamp, easing: EASE });
  const oo = out != null ? interpolate(frame, [out * fps, (out + 0.5) * fps], [1, 0], clamp) : 1;
  return (
    <div style={{ fontFamily: FONT, fontWeight: weight, fontSize: size, color, letterSpacing: `${tr}em`, whiteSpace: "pre", opacity: oo, ...style }}>
      {text.split("").map((ch, i) => {
        const s = start + i * stagger;
        const o = interpolate(frame, [s * fps, (s + 0.5) * fps], [0, 1], { ...clamp, easing: EASE });
        return (
          <span key={i} style={{ display: "inline-block", opacity: o, filter: `blur(${(1 - o) * 12}px)`, translate: `0 ${(1 - o) * 18}px` }}>
            {ch === " " ? " " : ch}
          </span>
        );
      })}
    </div>
  );
};

/** Fondo tecnológico: azul noche con brillo esmeralda y retícula sutil. */
export const TechBackdrop: React.FC<{ hue?: string }> = ({ hue = "rgba(46,230,166,0.16)" }) => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1200px 700px at 70% 45%, ${hue}, rgba(0,0,0,0) 70%), radial-gradient(900px 600px at 15% 80%, rgba(25,90,180,0.18), rgba(0,0,0,0) 70%), linear-gradient(180deg, ${C.night} 0%, ${C.black} 100%)` }}>
      <AbsoluteFill style={{ opacity: 0.08, backgroundImage: "linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)", backgroundSize: "80px 80px", backgroundPosition: `0 ${frame * 0.4}px`, maskImage: "radial-gradient(ellipse at center, black 30%, transparent 75%)" }} />
    </AbsoluteFill>
  );
};
