import React from "react";
import { AbsoluteFill, Sequence, interpolate, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { CutFlash } from "./ui";
import { S1Problem } from "./scenes/S1Problem";
import { S2Solution } from "./scenes/S2Solution";
import { S3Barber, S3Gym, S3Store } from "./scenes/S3Examples";
import { S4AI } from "./scenes/S4AI";
import { S5Offer } from "./scenes/S5Offer";
import { S6CTA } from "./scenes/S6CTA";

/** Scene timeline in frames (30 fps). */
export const TIMELINE = [
  { name: "1 · Problema", from: 0, dur: 150, C: S1Problem },
  { name: "2 · Solución", from: 150, dur: 210, C: S2Solution },
  { name: "3a · Barberías", from: 360, dur: 150, C: S3Barber },
  { name: "3b · Gimnasios", from: 510, dur: 150, C: S3Gym },
  { name: "3c · Comercios", from: 660, dur: 150, C: S3Store },
  { name: "4 · IA", from: 810, dur: 210, C: S4AI },
  { name: "5 · Oferta", from: 1020, dur: 180, C: S5Offer },
  { name: "6 · CTA", from: 1200, dur: 180, C: S6CTA },
] as const;

export const TOTAL_FRAMES = 1380;

export const Promo: React.FC = () => {
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {TIMELINE.map(({ name, from, dur, C }) => (
        <Sequence key={name} name={name} from={from} durationInFrames={dur}>
          <C duration={dur} />
        </Sequence>
      ))}
      {TIMELINE.slice(1).map(({ name, from }) => (
        <Sequence key={`flash-${name}`} name={`Flash ${name}`} from={from - 4} durationInFrames={18}>
          <CutFlash />
        </Sequence>
      ))}
      <Audio
        src={staticFile("soundtrack.wav")}
        volume={(f) =>
          interpolate(f, [0, 4, TOTAL_FRAMES - 6, TOTAL_FRAMES], [0, 1, 1, 0], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          })
        }
      />
    </AbsoluteFill>
  );
};
