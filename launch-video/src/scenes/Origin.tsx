import React from "react";
import { AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig } from "remotion";
import { fadeInOut, Grade, KenBurns, Letterbox, LightLeak, Particles, Vignette } from "../lib";

// ACTO 1 — EL ORIGEN (0–18 s). Negro, viento, la naturaleza aparece lentamente.
const SHOTS: { img: string; from: number; to: number; kb: { from: [number, number, number]; to: [number, number, number] } }[] = [
  { img: "img/a1_horses.jpg", from: 2.2, to: 7.8, kb: { from: [1.06, 40, 0], to: [1.16, -40, -12] } },
  { img: "img/a1_horse_eye.jpg", from: 7.4, to: 10.8, kb: { from: [1.25, 0, 0], to: [1.12, 0, 0] } },
  { img: "img/a1_cattle.jpg", from: 10.4, to: 14.4, kb: { from: [1.05, -30, 10], to: [1.14, 30, -6] } },
  { img: "img/a1_calf.jpg", from: 14.0, to: 16.8, kb: { from: [1.1, 0, 0], to: [1.2, -20, -8] } },
  { img: "img/a1_horse_mane.jpg", from: 16.4, to: 18.6, kb: { from: [1.12, 20, 0], to: [1.2, -10, 0] } },
];

export const Origin: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      {SHOTS.map((s, i) => {
        const o = fadeInOut(frame, fps, s.from, i === 0 ? 2.2 : 0.6, s.to - 0.6, 0.6);
        return (
          <AbsoluteFill key={s.img} style={{ opacity: o }}>
            <Sequence from={Math.round(s.from * fps)} durationInFrames={Math.round((s.to - s.from) * fps)} layout="absolute-fill">
              <KenBurns src={s.img} dur={s.to - s.from} from={s.kb.from} to={s.kb.to} brightness={0.82} />
            </Sequence>
          </AbsoluteFill>
        );
      })}
      <Grade />
      <LightLeak start={4} dur={5} />
      <LightLeak start={12} dur={5} color="rgba(255,200,120,0.45)" />
      <AbsoluteFill style={{ opacity: fadeInOut(frame, fps, 3, 2, 17, 1) }}>
        <Particles count={45} color="rgba(255,220,160,0.9)" seed="dust" speed={0.5} size={0.7} opacity={0.5} />
      </AbsoluteFill>
      <Vignette strength={0.8} />
      <Letterbox />
    </AbsoluteFill>
  );
};
