import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import type { StylePreset } from "../../styles/presets";
import type { ResolvedScene } from "../../types";
import type { Layout } from "../layout";

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

const useEnter = (style: StylePreset, delay = 0, dur = 18) => {
  const frame = useCurrentFrame();
  const d = Math.max(6, Math.round(dur / style.energy));
  return interpolate(frame, [delay, delay + d], [0, 1], { ...clamp, easing: Easing.bezier(...style.ease) });
};

/** Exit ramp over the last frames of the scene so type leaves before the cut. */
const useExit = (dur = 8) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  return interpolate(frame, [durationInFrames - dur, durationInFrames], [1, 0], clamp);
};

const caseOf = (style: StylePreset, s: string) => (style.displayCase === "upper" ? s.toUpperCase() : s);

/** Display line with the style's title motion. */
export const DisplayLine: React.FC<{ text: string; style: StylePreset; size: number; delay?: number; color?: string; align?: "left" | "center"; weight?: number }> = ({
  text,
  style,
  size,
  delay = 0,
  color,
  align = "center",
  weight,
}) => {
  const frame = useCurrentFrame();
  const p = useEnter(style, delay, 20);
  const exit = useExit();
  const base: React.CSSProperties = {
    fontFamily: `"${style.fonts.display}", sans-serif`,
    fontWeight: weight ?? style.displayWeight,
    fontSize: size,
    lineHeight: 1.02,
    color: color ?? style.palette.text,
    textAlign: align,
    letterSpacing: `${style.tracking}em`,
    textShadow: `0 0 ${size * 0.5}px rgba(0,0,0,0.6)`,
    opacity: exit,
  };
  const t = caseOf(style, text);
  switch (style.titleMotion) {
    case "tracking-in":
      return (
        <div style={{ ...base, letterSpacing: `${interpolate(p, [0, 1], [0.6, style.tracking])}em`, opacity: p * exit, filter: `blur(${(1 - p) * size * 0.08}px)` }}>{t}</div>
      );
    case "blur-in":
      return <div style={{ ...base, opacity: p * exit, filter: `blur(${(1 - p) * size * 0.15}px)`, scale: String(interpolate(p, [0, 1], [1.06, 1])) }}>{t}</div>;
    case "slam":
      return (
        <div style={{ ...base, opacity: Math.min(1, p * 3) * exit, scale: String(interpolate(p, [0, 1], [1.7, 1])), filter: `blur(${(1 - p) * 6}px)` }}>{t}</div>
      );
    case "type-on": {
      const n = Math.round(interpolate(frame, [delay, delay + t.length * 1.2], [0, t.length], clamp));
      return <div style={base}>{t.slice(0, n)}<span style={{ opacity: frame % 16 < 8 ? 1 : 0 }}>▍</span></div>;
    }
    case "mask-rise":
    default:
      return (
        <div style={{ overflow: "hidden", paddingBottom: size * 0.08 }}>
          <div style={{ ...base, translate: `0px ${interpolate(p, [0, 1], [size * 1.1, 0])}px` }}>{t}</div>
        </div>
      );
  }
};

const Kicker: React.FC<{ text: string; style: StylePreset; u: number; align: "left" | "center" }> = ({ text, style, u, align }) => {
  const p = useEnter(style, 0, 14);
  const exit = useExit();
  return (
    <div style={{ display: "flex", justifyContent: align === "center" ? "center" : "flex-start", alignItems: "center", gap: 14 * u, opacity: p * exit, marginBottom: 18 * u }}>
      <div style={{ width: interpolate(p, [0, 1], [0, 46 * u]), height: 2 * u, background: style.palette.accent }} />
      <div style={{ fontFamily: `"${style.fonts.mono}", monospace`, fontSize: 24 * u, letterSpacing: "0.32em", color: style.palette.accent, textTransform: "uppercase" }}>{text}</div>
      <div style={{ width: interpolate(p, [0, 1], [0, 46 * u]), height: 2 * u, background: style.palette.accent, display: align === "center" ? "block" : "none" }} />
    </div>
  );
};

const Sub: React.FC<{ text: string; style: StylePreset; u: number; align: "left" | "center"; delay?: number }> = ({ text, style, u, align, delay = 8 }) => {
  const p = useEnter(style, delay, 16);
  const exit = useExit();
  return (
    <div style={{ fontFamily: `"${style.fonts.body}", sans-serif`, fontWeight: 400, fontSize: 34 * u, color: style.palette.muted, textAlign: align, marginTop: 20 * u, opacity: p * exit, translate: `0px ${(1 - p) * 20 * u}px`, letterSpacing: "0.01em" }}>
      {text}
    </div>
  );
};

/** Big number that counts up to its value (keeps any unit text intact). */
const StatValue: React.FC<{ value: string; style: StylePreset; size: number; align: "left" | "center" }> = ({ value, style, size, align }) => {
  const frame = useCurrentFrame();
  const p = useEnter(style, 2, 26);
  const exit = useExit();
  const m = value.match(/^([^0-9]*)([0-9]+(?:[.,][0-9]+)?)(.*)$/);
  let shown = value;
  if (m) {
    const num = parseFloat(m[2].replace(",", "."));
    const decimals = (m[2].split(/[.,]/)[1] || "").length;
    const sep = m[2].includes(",") ? "," : ".";
    const v = (num * interpolate(frame, [2, 2 + 26 / style.energy], [0, 1], { ...clamp, easing: Easing.bezier(0.16, 1, 0.3, 1) })).toFixed(decimals).replace(".", sep);
    shown = `${m[1]}${v}${m[3]}`;
  }
  return (
    <div
      style={{
        fontFamily: `"${style.fonts.display}", sans-serif`,
        fontWeight: style.displayWeight,
        fontSize: size,
        lineHeight: 0.95,
        whiteSpace: "nowrap",
        color: style.palette.text,
        textAlign: align,
        letterSpacing: "-0.02em",
        opacity: Math.min(1, p * 2) * exit,
        filter: `blur(${(1 - p) * 10}px)`,
        fontVariantNumeric: "tabular-nums",
        textShadow: `0 0 ${size * 0.35}px ${style.palette.accent}66`,
      }}
    >
      {shown}
    </div>
  );
};

const BatteryBar: React.FC<{ style: StylePreset; u: number; align: "left" | "center" }> = ({ style, u, align }) => {
  const frame = useCurrentFrame();
  const fill = interpolate(frame, [6, 6 + 40 / style.energy], [0.04, 1], { ...clamp, easing: Easing.bezier(0.45, 0, 0.15, 1) });
  const exit = useExit();
  return (
    <div style={{ display: "flex", justifyContent: align === "center" ? "center" : "flex-start", marginTop: 28 * u, opacity: exit }}>
      <div style={{ width: 360 * u, height: 26 * u, border: `2px solid ${style.palette.text}88`, borderRadius: 8 * u, padding: 4 * u, position: "relative" }}>
        <div style={{ width: `${fill * 100}%`, height: "100%", borderRadius: 4 * u, background: `linear-gradient(90deg, ${style.palette.accent}, #ffffff)`, boxShadow: `0 0 ${20 * u}px ${style.palette.accent}` }} />
        <div style={{ position: "absolute", right: -10 * u, top: 7 * u, width: 6 * u, height: 12 * u, background: `${style.palette.text}88`, borderRadius: 2 * u }} />
      </div>
    </div>
  );
};

/** End card: brand wordmark, tagline, CTA pill. */
const EndCard: React.FC<{ scene: ResolvedScene; style: StylePreset; layout: Layout; brand: string; product?: string; tagline?: string; cta?: string }> = ({
  scene,
  style,
  layout,
  brand,
  product,
  tagline,
  cta,
}) => {
  const { width, height } = useVideoConfig();
  const u = layout.u;
  const p = useEnter(style, 4, 22);
  const p2 = useEnter(style, 16, 18);
  const left = layout.text.align === "left";
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: left ? "flex-start" : "center", paddingLeft: left ? layout.text.x * width : 0, paddingTop: (left ? layout.end.y : layout.end.y) * height }}>
      <div style={{ textAlign: left ? "left" : "center", width: left ? width * 0.42 : width * 0.86 }}>
        <div style={{ fontFamily: `"${style.fonts.display}", sans-serif`, fontWeight: style.displayWeight, fontSize: 132 * u, lineHeight: 1, color: style.palette.text, letterSpacing: `${interpolate(p, [0, 1], [0.4, 0.02])}em`, opacity: p, filter: `blur(${(1 - p) * 12}px)` }}>
          {caseOf(style, brand)}
          {product ? <span style={{ color: style.palette.accent }}>{` ${caseOf(style, product)}`}</span> : null}
        </div>
        <div style={{ height: 2 * u, width: interpolate(p2, [0, 1], [0, left ? 220 * u : 320 * u]), background: style.palette.accent, margin: left ? `${26 * u}px 0` : `${26 * u}px auto`, boxShadow: `0 0 ${16 * u}px ${style.palette.accent}` }} />
        {tagline ? (
          <div style={{ fontFamily: `"${style.fonts.body}", sans-serif`, fontSize: 40 * u, color: style.palette.text, opacity: p2, translate: `0px ${(1 - p2) * 16 * u}px` }}>{scene.subtitle ?? tagline}</div>
        ) : null}
        {cta ? (
          <div style={{ display: "inline-block", marginTop: 34 * u, padding: `${16 * u}px ${38 * u}px`, borderRadius: 999, border: `2px solid ${style.palette.accent}`, color: "#fff", fontFamily: `"${style.fonts.mono}", monospace`, fontSize: 24 * u, letterSpacing: "0.28em", opacity: p2, background: `${style.palette.accent}22`, boxShadow: `0 0 ${30 * u}px ${style.palette.accent}55` }}>
            {cta.toUpperCase()}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

/** All on-screen type for one scene. Rendered inside the scene's <Sequence>. */
export const SceneText: React.FC<{
  scene: ResolvedScene;
  style: StylePreset;
  layout: Layout;
  brand: { name: string; product?: string; tagline?: string; cta?: string };
}> = ({ scene, style, layout, brand }) => {
  const { width, height } = useVideoConfig();
  const u = layout.u;
  const align = layout.text.align;
  if (scene.kind === "endcard") {
    return <EndCard scene={scene} style={style} layout={layout} brand={brand.name} product={brand.product} tagline={brand.tagline} cta={brand.cta} />;
  }
  const isStat = !!scene.stat;
  const box: React.CSSProperties = {
    position: "absolute",
    left: layout.text.x * width,
    top: (isStat ? layout.stat.y : layout.text.y) * height,
    width: layout.text.w * width,
    display: "flex",
    flexDirection: "column",
    alignItems: align === "center" ? "center" : "flex-start",
  };
  const titleSize = (scene.kind === "reveal" ? 150 : 96) * u;
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={box}>
        {scene.kicker ? <Kicker text={scene.kicker} style={style} u={u} align={align} /> : null}
        {scene.stat ? (
          <>
            <StatValue value={scene.stat.value} style={style} size={190 * u} align={align} />
            <Sub text={scene.stat.label} style={style} u={u} align={align} delay={10} />
            {scene.kind === "energy" ? <BatteryBar style={style} u={u} align={align} /> : null}
          </>
        ) : null}
        {!scene.stat && scene.title
          ? scene.title.split("\n").map((line, i) => <DisplayLine key={i} text={line} style={style} size={titleSize} delay={i * 5} align={align} color={i === 1 && scene.kind === "reveal" ? style.palette.accent : undefined} />)
          : null}
        {!scene.stat && scene.subtitle ? <Sub text={scene.subtitle} style={style} u={u} align={align} /> : null}
      </div>
    </AbsoluteFill>
  );
};
