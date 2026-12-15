import React from "react";
import { AbsoluteFill, interpolate, random, useCurrentFrame } from "remotion";
import { CLAMP, DISPLAY, EASE_OUT, RED, UI, WHITE, prog } from "../theme";
import { Headline, SceneShell, TechBackground } from "../ui";

const HudRings: React.FC<{ frame: number }> = ({ frame }) => (
  <svg width={1400} height={1400} viewBox="-700 -700 1400 1400" style={{ position: "absolute", left: -160, top: 260, opacity: 0.55 }}>
    {[620, 520, 430, 340].map((r, i) => (
      <circle
        key={r}
        r={r}
        fill="none"
        stroke={RED}
        strokeWidth={i === 1 ? 3 : 1.5}
        strokeOpacity={0.25 + i * 0.12}
        strokeDasharray={i % 2 ? "4 18" : `${r * 0.9} ${r * 0.5}`}
        transform={`rotate(${(i % 2 ? -1 : 1) * frame * (0.6 + i * 0.4)})`}
        pathLength={undefined}
      />
    ))}
  </svg>
);

const PlaneIcon: React.FC<{ s: number }> = ({ s }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={WHITE} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round">
    <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
  </svg>
);

export const S6CTA: React.FC<{ duration: number }> = ({ duration }) => {
  const frame = useCurrentFrame();
  const lines = ["TU IDEA.", "TU NEGOCIO.", "TU PROPIA APLICACIÓN."];
  const cta = prog(frame, 94, 18);
  const ctaPulse = frame > 112 ? 1 + Math.sin((frame - 112) / 5) * 0.03 : 1;
  const endFade = interpolate(frame, [duration - 6, duration], [1, 0.0], CLAMP);
  return (
    <SceneShell duration={duration + 20} inFrames={8}>
      <AbsoluteFill style={{ opacity: endFade }}>
        <TechBackground glowY={45} glowStrength={0.3} grid particles={60} />
        <HudRings frame={frame} />
        {/* horizontal scan lines */}
        {new Array(6).fill(0).map((_, i) => {
          const y = (random(`sl${i}`) * 1920 + frame * (6 + i * 3)) % 1920;
          return (
            <div
              key={i}
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: y,
                height: 1.5,
                background: `linear-gradient(90deg, transparent, rgba(255,30,45,0.6), transparent)`,
              }}
            />
          );
        })}
        <AbsoluteFill style={{ padding: "400px 70px 0", alignItems: "center" }}>
          {lines.map((l, i) => {
            const p = prog(frame, [3, 27, 54][i], 16);
            const last = i === lines.length - 1;
            return (
              <div
                key={l}
                style={{
                  fontFamily: DISPLAY,
                  fontWeight: 900,
                  fontSize: last ? 86 : 118,
                  lineHeight: 1.08,
                  letterSpacing: "-0.01em",
                  color: last ? RED : WHITE,
                  textShadow: last ? `0 0 50px rgba(255,30,45,0.7)` : undefined,
                  textAlign: "center",
                  opacity: p,
                  translate: `0px ${(1 - p) * 60}px`,
                  scale: `${interpolate(p, [0, 1], [1.25, 1], { easing: EASE_OUT })}`,
                  filter: `blur(${(1 - p) * 14}px)`,
                  marginTop: last ? 14 : 0,
                }}
              >
                {l}
              </div>
            );
          })}
          <div
            style={{
              height: 4,
              width: interpolate(prog(frame, 70, 24), [0, 1], [0, 760]),
              background: `linear-gradient(90deg, transparent, ${RED}, transparent)`,
              margin: "50px 0 46px",
              boxShadow: `0 0 20px ${RED}`,
            }}
          />
          <Headline
            text={"¿Qué necesitás para tu negocio?\n*Yo lo desarrollo.*"}
            start={74}
            size={56}
            weight={700}
            stagger={2}
            font={UI}
            lineHeight={1.25}
          />
          <div
            style={{
              marginTop: 110,
              display: "flex",
              alignItems: "center",
              gap: 26,
              padding: "36px 44px",
              borderRadius: 120,
              background: `linear-gradient(135deg, ${RED}, #a10014)`,
              boxShadow: `0 0 0 3px rgba(255,255,255,0.18), 0 0 ${60 + Math.sin(frame / 5) * 25}px rgba(255,30,45,0.9)`,
              fontFamily: DISPLAY,
              fontWeight: 900,
              fontSize: 40,
              color: WHITE,
              letterSpacing: "0.01em",
              opacity: cta,
              scale: `${interpolate(cta, [0, 1], [0.7, 1]) * ctaPulse}`,
              translate: `0px ${(1 - cta) * 40}px`,
              whiteSpace: "nowrap",
            }}
          >
            <PlaneIcon s={48} />
            ESCRIBIME POR DM Y EMPECEMOS
          </div>
        </AbsoluteFill>
        <div
          style={{
            position: "absolute",
            bottom: 170,
            left: 0,
            right: 0,
            textAlign: "center",
            fontFamily: UI,
            fontWeight: 700,
            fontSize: 30,
            letterSpacing: "0.22em",
            color: "rgba(255,255,255,0.55)",
            opacity: prog(frame, 120, 20),
          }}
        >
          APPS WEB · SISTEMAS DE GESTIÓN · PÁGINAS WEB
        </div>
      </AbsoluteFill>
    </SceneShell>
  );
};
