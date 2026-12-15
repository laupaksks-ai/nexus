import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion";
import { CLAMP, DISPLAY, RED, WHITE, prog } from "../theme";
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

export const S5Offer: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const dev = prog(frame, 0, 30);
  const badge = prog(frame, 52, 18);
  const pulse = 1 + Math.sin((frame - 52) / 5) * 0.025 * (frame > 70 ? 1 : 0);
  const shine = interpolate((frame - 70) % 50, [0, 22], [-40, 140], CLAMP);
  const orbit = interpolate(frame, [0, duration], [-6, 6]);
  return (
    <SceneShell duration={duration}>
      <TechBackground glowY={35} glowStrength={0.42} />
      <Glow size={1000} x={540} y={620} opacity={0.35} />
      <AbsoluteFill style={{ perspective: 2000 }}>
        <div
          style={{
            position: "absolute",
            left: 120,
            top: 240,
            opacity: dev,
            scale: `${interpolate(dev, [0, 1], [0.8, 1])}`,
            rotate: `y ${orbit}deg`,
          }}
        >
          <Laptop width={760}>
            <DesktopDashboard start={4} scale={760 / 640} />
          </Laptop>
        </div>
        <div
          style={{
            position: "absolute",
            left: 690,
            top: 400 + Math.sin(frame / 20) * 10,
            opacity: dev,
            translate: `${(1 - dev) * 200}px 0px`,
            rotate: "-5deg",
          }}
        >
          <Phone width={260}>
            <MobileDashboard start={10} scale={260 / 200} />
          </Phone>
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ top: 1040, padding: "0 80px" }}>
        <Headline text={"Planes con\n*suscripción* mensual."} start={14} size={84} weight={900} />
      </AbsoluteFill>
      <div
        style={{
          position: "absolute",
          top: 1360,
          left: 70,
          right: 70,
          padding: "50px 30px",
          borderRadius: 40,
          background: `linear-gradient(135deg, ${RED} 0%, #c00018 55%, #7a000e 100%)`,
          boxShadow: `0 0 0 3px rgba(255,255,255,0.15), 0 0 90px rgba(255,30,45,0.8), 0 30px 80px rgba(0,0,0,0.8)`,
          textAlign: "center",
          fontFamily: DISPLAY,
          fontWeight: 900,
          fontSize: 92,
          lineHeight: 1.02,
          color: WHITE,
          opacity: badge,
          scale: `${interpolate(badge, [0, 1], [1.6, 1]) * pulse}`,
          filter: `blur(${(1 - badge) * 12}px)`,
          overflow: "hidden",
        }}
      >
        ¡7 DÍAS DE
        <br />
        PRUEBA GRATIS!
        <div
          style={{
            position: "absolute",
            top: 0,
            bottom: 0,
            left: `${shine}%`,
            width: "30%",
            background: "linear-gradient(100deg, transparent, rgba(255,255,255,0.45), transparent)",
            rotate: "15deg",
          }}
        />
      </div>
    </SceneShell>
  );
};
