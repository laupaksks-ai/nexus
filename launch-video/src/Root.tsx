import React from "react";
import { Composition, Folder } from "remotion";
import { Film } from "./Film";
import { FPS, TOTAL, ACT } from "./timing";
import { Origin } from "./scenes/Origin";
import { Challenge } from "./scenes/Challenge";
import { LogoReveal } from "./scenes/LogoReveal";
import { Ecosystem } from "./scenes/Ecosystem";
import { Intelligence } from "./scenes/Intelligence";
import { Offline } from "./scenes/Offline";
import { Purpose } from "./scenes/Purpose";
import { Finale } from "./scenes/Finale";

const d = (a: readonly [number, number]) => Math.round((a[1] - a[0]) * FPS);

// Se diseña en 1920×1080 y se renderiza con --scale=2 → 3840×2160 (4K UHD) nítido.
export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="VetguardLaunch" component={Film} durationInFrames={TOTAL * FPS} fps={FPS} width={1920} height={1080} />
    <Folder name="Actos">
      <Composition id="A1-Origen" component={Origin} durationInFrames={d(ACT.origin)} fps={FPS} width={1920} height={1080} />
      <Composition id="A2-Desafio" component={Challenge} durationInFrames={d(ACT.challenge)} fps={FPS} width={1920} height={1080} />
      <Composition id="A3-Logo" component={() => <LogoReveal titleAt={3.2} subtitleAt={7.0} />} durationInFrames={d(ACT.birth)} fps={FPS} width={1920} height={1080} />
      <Composition id="A4-Ecosistema" component={Ecosystem} durationInFrames={d(ACT.ecosystem)} fps={FPS} width={1920} height={1080} />
      <Composition id="A5-Intelligence" component={Intelligence} durationInFrames={d(ACT.ai)} fps={FPS} width={1920} height={1080} />
      <Composition id="A6-SinConexion" component={Offline} durationInFrames={d(ACT.offline)} fps={FPS} width={1920} height={1080} />
      <Composition id="A7-Proposito" component={Purpose} durationInFrames={d(ACT.purpose)} fps={FPS} width={1920} height={1080} />
      <Composition id="A8-Final" component={Finale} durationInFrames={d(ACT.finale)} fps={FPS} width={1920} height={1080} />
    </Folder>
  </>
);
