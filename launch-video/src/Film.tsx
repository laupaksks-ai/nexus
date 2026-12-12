import React from "react";
import { AbsoluteFill, interpolate, Sequence, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { Audio } from "@remotion/media";
import { Grain, Subtitles } from "./lib";
import { ACT, CUES, VO } from "./timing";
import { Origin } from "./scenes/Origin";
import { Challenge } from "./scenes/Challenge";
import { LogoReveal } from "./scenes/LogoReveal";
import { Ecosystem } from "./scenes/Ecosystem";
import { Intelligence } from "./scenes/Intelligence";
import { Offline } from "./scenes/Offline";
import { Purpose } from "./scenes/Purpose";
import { Finale } from "./scenes/Finale";

const span = (a: readonly [number, number], fps: number, tail = 0) => ({ from: Math.round(a[0] * fps), durationInFrames: Math.round((a[1] - a[0] + tail) * fps) });

/** La música baja (ducking) mientras habla el narrador. */
function musicVolume(f: number, fps: number) {
  const t = f / fps;
  // distancia (s) al tramo de narración más cercano; 0 si está hablando
  const dist = VO.reduce((m, v) => Math.min(m, Math.max(0, v.start - 0.3 - t, t - (v.start + v.dur + 0.2))), 99);
  return interpolate(dist, [0, 0.6], [0.4, 0.85], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
}

export const Film: React.FC = () => {
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <Sequence name="1 · El origen" {...span(ACT.origin, fps, 0.6)} layout="absolute-fill"><Origin /></Sequence>
      <Sequence name="2 · El desafío" {...span(ACT.challenge, fps)} layout="absolute-fill"><Challenge /></Sequence>
      <Sequence name="3 · Nacimiento" {...span(ACT.birth, fps, 0.4)} layout="absolute-fill">
        <AbsoluteFill style={{ opacity: 1 }}>
          <BirthFade><LogoReveal titleAt={3.2} subtitleAt={7.0} /></BirthFade>
        </AbsoluteFill>
      </Sequence>
      <Sequence name="4 · Ecosistema" {...span(ACT.ecosystem, fps)} layout="absolute-fill"><Ecosystem /></Sequence>
      <Sequence name="5 · Intelligence" {...span(ACT.ai, fps)} layout="absolute-fill"><Intelligence /></Sequence>
      <Sequence name="6 · Sin conexión" {...span(ACT.offline, fps)} layout="absolute-fill"><Offline /></Sequence>
      <Sequence name="7 · Propósito" {...span(ACT.purpose, fps)} layout="absolute-fill"><Purpose /></Sequence>
      <Sequence name="8 · Gran final" {...span(ACT.finale, fps)} layout="absolute-fill"><Finale /></Sequence>

      <Grain opacity={0.055} />
      <Subtitles cues={CUES} />

      {/* Audio: música original, diseño sonoro y narración */}
      <Audio src={staticFile("audio/music.wav")} volume={(f) => musicVolume(f, fps)} />
      <Audio src={staticFile("audio/sfx.wav")} volume={0.75} />
      {VO.map((v) => (
        <Sequence key={v.id} name={`VO ${v.id}`} from={Math.round(v.start * fps)} durationInFrames={Math.ceil((v.dur + 0.3) * fps)} layout="none">
          <Audio src={staticFile(`audio/vo_${v.id}.wav`)} volume={1.0} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

const BirthFade: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const o = interpolate(f, [0, 0.25 * fps, 12.4 * fps, 13.2 * fps], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
};
