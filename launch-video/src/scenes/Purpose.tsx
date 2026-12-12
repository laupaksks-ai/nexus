import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { C, EASE, fadeInOut, FONT, Grade, KenBurns, Letterbox, LightLeak, Particles, Vignette } from "../lib";

// ACTO 7 — EL PROPÓSITO (108–118 s, local 0–10).
const SHOTS: { img: string; from: number; to: number; kb: [[number, number, number], [number, number, number]] }[] = [
  { img: "img/a7_vet_horse.jpg", from: 0, to: 2.2, kb: [[1.06, 20, 0], [1.14, -20, -6]] },
  { img: "img/a7_dog.jpg", from: 1.9, to: 3.8, kb: [[1.12, 0, 0], [1.2, -10, -6]] },
  { img: "img/a7_inspector.jpg", from: 3.5, to: 5.4, kb: [[1.06, -20, 0], [1.14, 20, -6]] },
  { img: "img/a7_cat.jpg", from: 5.1, to: 6.6, kb: [[1.14, 0, 0], [1.22, 10, -4]] },
  { img: "img/a7_aerial.jpg", from: 6.3, to: 10.4, kb: [[1.04, 0, 0], [1.16, 0, 20]] },
];
const WORDS = [
  { t: 1.0, w: "Más organización." },
  { t: 2.45, w: "Más prevención." },
  { t: 3.9, w: "Más información." },
];

export const Purpose: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {SHOTS.map((s) => (
        <AbsoluteFill key={s.img} style={{ opacity: fadeInOut(frame, fps, s.from, 0.35, s.to - 0.35, 0.35) }}>
          <Sequence from={Math.round(s.from * fps)} layout="absolute-fill">
            <KenBurns src={s.img} dur={s.to - s.from} from={s.kb[0]} to={s.kb[1]} brightness={0.78} />
          </Sequence>
        </AbsoluteFill>
      ))}
      <Grade />
      <LightLeak start={0.5} dur={4} color="rgba(255,190,110,0.4)" />
      <Particles count={30} color="rgba(255,225,170,0.9)" seed="pur" speed={0.4} size={0.6} opacity={0.4} />
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "flex-start", paddingLeft: 170, flexDirection: "column", gap: 6 }}>
        {WORDS.map((w) => {
          const o = interpolate(t, [w.t, w.t + 0.5, 5.4, 5.9], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE });
          return (
            <div key={w.w} style={{ opacity: o, translate: `${(1 - o) * -40}px 0`, filter: `blur(${(1 - o) * 8}px)`, fontFamily: FONT, fontSize: 92, fontWeight: 600, color: C.text, letterSpacing: "-0.01em", textShadow: "0 4px 40px rgba(0,0,0,0.7)" }}>
              {w.w}
            </div>
          );
        })}
      </AbsoluteFill>
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center" }}>
        <div style={{ opacity: interpolate(t, [6.3, 7.0, 9.4, 10], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }), fontFamily: FONT, fontSize: 76, fontWeight: 500, color: C.text, textAlign: "center", lineHeight: 1.15, textShadow: "0 4px 50px rgba(0,0,0,0.8)" }}>
          Una visión integral<br />de la <span style={{ color: C.emerald }}>salud animal</span>.
        </div>
      </AbsoluteFill>
      <Vignette strength={0.8} />
      <Letterbox />
    </AbsoluteFill>
  );
};
