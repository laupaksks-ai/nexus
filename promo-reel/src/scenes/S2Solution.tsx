import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { CLAMP, prog } from "../theme";
import {
  DesktopDashboard,
  Glow,
  Headline,
  Laptop,
  MobileDashboard,
  Phone,
  SceneShell,
  TechBackground,
} from "../ui";

export const S2Solution: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const lp = prog(frame, 6, 34);
  const pp = prog(frame, 20, 34);
  const float = Math.sin(frame / 22) * 10;
  const drift = interpolate(frame, [0, duration], [0, -30], CLAMP);
  return (
    <SceneShell duration={duration}>
      <TechBackground glowY={52} glowStrength={0.4} />
      <Glow size={1100} x={540} y={1060} opacity={0.35} />
      <AbsoluteFill style={{ padding: "170px 80px 0" }}>
        <Headline
          text={"Yo creo *aplicaciones*\ny *sistemas*\npersonalizados"}
          start={4}
          size={90}
          weight={900}
        />
      </AbsoluteFill>
      <AbsoluteFill style={{ perspective: 2200 }}>
        <div
          style={{
            position: "absolute",
            left: 60,
            top: 720 + drift,
            opacity: lp,
            translate: `0px ${(1 - lp) * 260}px`,
            rotate: `x ${interpolate(lp, [0, 1], [35, 8])}deg`,
            transformStyle: "preserve-3d",
          }}
        >
          <Laptop width={840}>
            <DesktopDashboard start={18} scale={840 / 640} />
          </Laptop>
        </div>
        <div
          style={{
            position: "absolute",
            left: 700,
            top: 860 + float + drift,
            opacity: pp,
            translate: `${(1 - pp) * 300}px 0px`,
            rotate: `${interpolate(pp, [0, 1], [14, -4])}deg`,
          }}
        >
          <Phone width={290}>
            <MobileDashboard start={30} scale={290 / 200} />
          </Phone>
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ padding: "0 80px", justifyContent: "flex-end", paddingBottom: 230 }}>
        <Headline
          text={"según lo que *TU*\nnegocio necesita."}
          start={70}
          size={74}
          weight={800}
        />
      </AbsoluteFill>
    </SceneShell>
  );
};
