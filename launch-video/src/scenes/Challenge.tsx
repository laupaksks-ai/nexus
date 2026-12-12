import React from "react";
import { AbsoluteFill, interpolate, random, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { C, EASE, EASE_IN_OUT, fadeInOut, FONT, Grade, KenBurns, Letterbox, MONO, Vignette } from "../lib";

// ACTO 2 — EL DESAFÍO (18–32 s, tiempo local 0–14). Problemas reales del trabajo sanitario.
const PROBLEMS = [
  { t: 1.6, text: "Información dispersa", x: 300, y: 330, r: -4 },
  { t: 3.4, text: "Registros manuales", x: 1180, y: 280, r: 3 },
  { t: 5.4, text: "Controles pendientes", x: 520, y: 640, r: 2 },
  { t: 7.4, text: "Seguimiento difícil", x: 1250, y: 610, r: -3 },
  { t: 9.2, text: "Lugares sin conectividad", x: 820, y: 450, r: 1 },
];
const ICONS = ["▤", "✎", "◷", "↻", "⌁"];

export const Challenge: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const pull = interpolate(frame, [11.6 * fps, 13.4 * fps], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE_IN_OUT });
  const flash = interpolate(frame, [13.3 * fps, 13.7 * fps, 14 * fps], [0, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <AbsoluteFill style={{ opacity: fadeInOut(frame, fps, 0, 0.8, 6.6, 0.8) }}>
        <KenBurns src="img/a2_records.jpg" dur={7.5} from={[1.05, 0, 0]} to={[1.15, -40, 0]} brightness={0.55} blur={1.2} />
      </AbsoluteFill>
      <Sequence from={Math.round(6.6 * fps)} layout="absolute-fill">
        <AbsoluteFill style={{ opacity: fadeInOut(frame, fps, 6.6, 0.8, 12.2, 1.2) }}>
          <KenBurns src="img/a2_corral.jpg" dur={7.5} from={[1.1, 30, 0]} to={[1.2, -30, 0]} brightness={0.5} blur={1.5} />
        </AbsoluteFill>
      </Sequence>
      <Grade tint="rgba(10,20,40,0.6)" />
      <AbsoluteFill style={{ background: "rgba(4,8,16,0.35)", mixBlendMode: "multiply" }} />
      {/* fragmentos de información dispersa que luego convergen en un punto de luz */}
      {PROBLEMS.map((p, i) => {
        const o = interpolate(frame, [p.t * fps, (p.t + 0.7) * fps], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE });
        const drift = Math.sin((frame / fps + i) * 0.8) * 8;
        const x = p.x + (width / 2 - 170 - p.x) * pull;
        const y = p.y + drift + (height / 2 - 40 - p.y) * pull;
        const jitter = frame % 9 === i ? (random(`j${frame}${i}`) - 0.5) * 6 : 0;
        return (
          <div key={p.text} style={{ position: "absolute", left: x + jitter, top: y, opacity: o * (1 - pull * 0.9), scale: String((0.94 + 0.06 * o) * (1 - pull * 0.7)), rotate: `${p.r * (1 - pull)}deg`, filter: `blur(${pull * 6}px)` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "18px 28px", borderRadius: 14, background: "rgba(14,20,30,0.72)", border: "1px solid rgba(255,255,255,0.10)", boxShadow: "0 30px 60px rgba(0,0,0,0.55)", backdropFilter: "blur(6px)" }}>
              <span style={{ fontFamily: MONO, fontSize: 30, color: i % 2 ? C.amber : C.red, opacity: 0.9 }}>{ICONS[i]}</span>
              <span style={{ fontFamily: FONT, fontSize: 40, fontWeight: 500, color: "#dfe7ee", letterSpacing: "0.01em" }}>{p.text}</span>
            </div>
          </div>
        );
      })}
      {/* núcleo de luz esmeralda: el nacimiento de la solución */}
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: pull }}>
        <div style={{ width: 40 + pull * 60, height: 40 + pull * 60, borderRadius: "50%", background: C.emerald, boxShadow: `0 0 ${120 * pull}px ${60 * pull}px rgba(46,230,166,0.7)` }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "#d9fff0", opacity: flash * 0.85 }} />
      <Vignette strength={0.85} />
      <Letterbox />
    </AbsoluteFill>
  );
};
